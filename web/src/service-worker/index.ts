import {version} from '$app/env';
import {prerendered} from '$app/manifest';
import {asset, resolve} from '$app/paths';
import * as emitted from 'virtual:emitted-files';
import {cachedResponse, pageWithoutQuery} from './cached';
import {createFetchAndUpdateCache} from './fetch-and-update-cache';
import {fillPrecache} from './fill-precache';
import {answeredByWorker} from './intercept';
import {splitPrecache} from './precache';
import {
	askClient,
	clientForNotification,
	notificationFromPush,
	notificationTarget,
	samePage,
	type NotificationClickMessage,
} from './push';

const ID = version; // + '-1';

const sw = self as unknown as ServiceWorkerGlobalScope;

// ------------------- CONFIG ---------------------------
const DEV = true;
const OFFLINE_CACHE = 'all';
// Icon/badge used for the DEFAULT push notification (when the push payload
// carries no icon of its own). pwag regenerates pwa/favicon-512.png from
// src/web-config.json's `icon` on every build, so the image content is already
// config-driven; keep the path here in ONE place so a fork that renames the
// generated file only edits this line.
//
// The path is resolved relative to the service worker's own URL (not the
// origin root) so it works under a base path / IPFS gateway, where the app is
// served from a sub-path and an absolute "/pwa/…" URL would miss the prefix.
// This mirrors the approach already used in handleNotificationClick below.
const swFolder = sw.location.pathname.substring(
	0,
	sw.location.pathname.lastIndexOf('/') + 1,
);
const NOTIFICATION_ICON = swFolder + 'pwa/favicon-512.png';
// ------------------------------------------------------

// what the app does not work without, and its other static files: see
// ./fill-precache.ts
let APP: string[] = [];
let PAGES: string[] = [];
let FILES: string[] = [];
if (OFFLINE_CACHE === 'all') {
	// `$app/manifest`'s paths are relative to the base; `resolve()` and
	// `asset()` prefix it, which in the worker is derived from the worker's own
	// URL, so the precache stays under a base unknown at build time (an IPFS
	// CID). `emitted`, not the manifest's `immutable` and `assets`, which miss
	// the web workers and the static files written during the build
	// (vite.emitted-files.ts); its paths are plain strings, which the generated
	// types of both refuse, hence the casts.
	const files = splitPrecache(emitted.files);
	APP = [
		...emitted.app.map((path) => resolve(path as any)),
		...files.required.map((path) => asset(path as any)),
	];
	PAGES = prerendered.map(({path}) => resolve(path));
	FILES = files.optional.map((path) => asset(path as any));
}
// NOTE: could support more cache option than just 'all;

let _logEnabled = false;
function log(...args: any[]) {
	if (_logEnabled) {
		console.debug(`[Service Worker #${ID}] ${args[0]}`, ...args.slice(1));
	}
}

// Create a unique cache name for this deployment
const CACHE_NAME = `cache-${version}`;

const regexesOnlineFirst: string[] = [];
if (DEV) {
	regexesOnlineFirst.push('localhost');
}

const regexesOnlineOnly: string[] = [];

// NOTE: we could add more caching option, fonts for example could come to a specific domain
//  Also we might not want to cache all .pngs / .svgs
const regexesCacheFirst = [sw.location.origin, 'cdn', '.*\\.png$', '.*\\.svg$'];

const regexesCacheOnly: string[] = [];

// If the url doesn't match any of those regexes, it will do online first

log(`Origin: ${sw.location.origin}`);

sw.addEventListener('install', (event) => {
	log('Install');
	event.waitUntil(
		fillPrecache({
			caches,
			name: CACHE_NAME,
			fetch: (url, init) => fetch(url, init),
			required: APP,
			pages: PAGES,
			version,
			files: FILES,
			// not `log`, which is off: whoever deployed it wants to know
			leftOut: (url, status) =>
				console.warn(
					`[Service Worker #${ID}] not cached, the host answered ${status}: ${url}`,
				),
		}).then(() => {
			// sw.skipWaiting();
			log(`cache fully fetched!`);
		}),
	);
});

sw.addEventListener('activate', (event) => {
	log('Activate');
	event.waitUntil(
		caches.keys().then((cacheNames) => {
			return Promise.all(
				cacheNames.map((thisCacheName) => {
					if (thisCacheName !== CACHE_NAME) {
						log(`Deleting: ${thisCacheName}`);
						return caches.delete(thisCacheName);
					}
				}),
			).then(() => sw.clients.claim());
		}),
	);
});

const fetchAndUpdateCache = createFetchAndUpdateCache({
	fetch: (request) => fetch(request),
	put: async (request, response) =>
		(await caches.open(CACHE_NAME)).put(request, response),
	log,
});

// `keepAlive` is the fetch event's waitUntil: a refresh that outlives the
// response must say so, or the browser may stop the worker partway through.
type KeepAlive = (promise: Promise<unknown>) => void;

const cacheFirst = {
	method: (request: Request, cache?: Response, keepAlive?: KeepAlive) => {
		log(`Cache first: ${request.url}`);
		// A cached page opened with a query is refreshed without it, where it is
		// kept: under each link's query it would be a copy that nothing reads. And
		// asked for without it, since the browser may still hold the version before
		// under that query. `manual`, as for any page being opened: a redirect
		// followed is an answer the browser refuses for a page.
		const page = cache && pageWithoutQuery(request, sw.location.origin, PAGES);
		const fromNetwork = fetchAndUpdateCache(
			page ? new Request(page, {redirect: 'manual'}) : request,
			cache,
			keepAlive,
		);
		if (cache) {
			// served from cache: the refresh continues in the background
			keepAlive?.(fromNetwork);
		}
		return cache || fromNetwork;
	},
	regexes: regexesCacheFirst,
};

const cacheOnly = {
	method: (request: Request, cache?: Response, keepAlive?: KeepAlive) => {
		log(`Cache only: ${request.url}`);
		return cache || fetchAndUpdateCache(request, cache, keepAlive);
	},
	regexes: regexesCacheOnly,
};

const onlineFirst = {
	method: (request: Request, cache?: Response, keepAlive?: KeepAlive) => {
		log(`Online first: ${request.url}`);
		return fetchAndUpdateCache(request, cache, keepAlive);
	},
	regexes: regexesOnlineFirst,
};

const onlineOnly = {
	method: (request: Request) => {
		log(`Online only: ${request.url}`);
		return fetch(request);
	},
	regexes: regexesOnlineOnly,
};

async function getResponse(event: FetchEvent): Promise<Response> {
	const request = event.request;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const registration = sw.registration;
	if (
		event.request.mode === 'navigate' &&
		event.request.method === 'GET' &&
		registration.waiting &&
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		(await sw.clients.matchAll()).length < 2
	) {
		log('only one client, skipWaiting as we navigate the page');
		registration.waiting.postMessage('skipWaiting');
		const response = new Response('', {headers: {Refresh: '0'}});
		return response;
	}

	const keepAlive: KeepAlive = (promise) => event.waitUntil(promise);
	const response = await cachedResponse(
		caches,
		request,
		sw.location.origin,
		PAGES,
	).then((cache) => {
		// The order matters !
		const patterns = [onlineFirst, onlineOnly, cacheFirst, cacheOnly];

		for (const pattern of patterns) {
			for (const regex of pattern.regexes) {
				if (RegExp(regex).test(request.url)) {
					return pattern.method(request, cache, keepAlive);
				}
			}
		}

		return onlineFirst.method(request, cache, keepAlive);
	});
	return response;
}

sw.addEventListener('fetch', (event: FetchEvent) => {
	// anything but a GET goes to the network untouched (intercept.ts says why)
	if (!answeredByWorker(event.request)) {
		return;
	}
	event.respondWith(getResponse(event));
});

// ------------------------------------------------------------------------------------------------
// MESSAGES FROM APP
// ------------------------------------------------------------------------------------------------

sw.addEventListener('message', async function (event) {
	if (event.data && event.data.type === 'debug') {
		// enable or disable logging
		// just need to send a object as message like {type: "debug", enabled: true, level: 5}
		_logEnabled = event.data.enabled && event.data.level >= 5;
		if (_logEnabled) {
			log(`log enabled ${event.data.level}`);
		}
	} else if (event.data && event.data.type === 'ping') {
		// to test replies from service worker and get its versio
		// see log function
		log('pong');
	} else if (event.data === 'skipWaiting') {
		// force the pending service worker to be activated
		log(`skipWaiting received`);
		event.waitUntil(sw.skipWaiting());
	}
});

// ------------------------------------------------------------------------------------------------
// PUSH NOTIFICATIONS
// ------------------------------------------------------------------------------------------------

async function getClientsStatus(): Promise<{
	atLeastOneVisible: WindowClient | undefined;
	atLeastOneFocused: WindowClient | undefined;
	atLeastOneVisibleAndFocused: WindowClient | undefined;
}> {
	// TODO: track last-active client so that when none is both focused and visible,
	// we can pick the best window to focus/navigate to.
	const windowClients = await sw.clients.matchAll({
		type: 'window',
		includeUncontrolled: true,
	});

	let atLeastOneVisible: WindowClient | undefined;
	let atLeastOneFocused: WindowClient | undefined;
	let atLeastOneVisibleAndFocused: WindowClient | undefined;
	for (var i = 0; i < windowClients.length; i++) {
		const windowClient = windowClients[i];
		const visible = windowClient.visibilityState === 'visible';
		const hasFocus = windowClient.focused;
		if (visible && !atLeastOneVisible) {
			atLeastOneVisible = windowClient;
		}
		if (hasFocus && !atLeastOneFocused) {
			atLeastOneFocused = windowClient;
		}
		if (hasFocus && visible) {
			atLeastOneVisibleAndFocused = windowClient;
			break;
		}
	}

	return {
		atLeastOneFocused,
		atLeastOneVisible,
		atLeastOneVisibleAndFocused,
	};
}

async function handlePush(data?: string) {
	const appActive = await getClientsStatus();

	// what the push becomes, and its payload's type, are ./push's (tested
	// there): the worker only shows it, or posts it to a focused page
	const notificationTuple = notificationFromPush(data, NOTIFICATION_ICON);

	log(`handlePush`, data, notificationTuple);

	if (appActive.atLeastOneVisibleAndFocused) {
		log(`posting notification to active app`, notificationTuple);
		appActive.atLeastOneVisibleAndFocused.postMessage({
			type: 'notification',
			notification: {
				title: notificationTuple.title,
				options: notificationTuple.options,
			},
		});
	} else {
		await sw.registration.showNotification(
			notificationTuple.title,
			notificationTuple.options,
		);
	}
}
sw.addEventListener('push', function (event: PushEvent) {
	const data = event.data?.text();
	event.waitUntil(handlePush(data));
});

// A click never reloads an open tab (QA F19): the contract is in ./push.ts.
async function handleNotificationClick(notification: Notification) {
	const path = notificationTarget(notification.data, swFolder);
	const url = path ? new URL(path, sw.location.href).href : undefined;
	const message: NotificationClickMessage = {
		type: 'notification-click',
		url,
		data: notification.data,
	};

	const windowClients = await sw.clients.matchAll({
		type: 'window',
		includeUncontrolled: true,
	});
	const client = clientForNotification(windowClients, url);

	if (!client) {
		log(`no tab open, opening ${url || swFolder}`);
		const opened = await sw.clients.openWindow?.(url || swFolder);
		// the new tab has loaded: it takes the click like any other, so the app
		// still sees the notification's data
		if (opened) {
			await askClient(opened, message);
		}
		return;
	}

	log(`click goes to the tab on ${client.url}`);
	// focus first, while the click still allows it
	await client.focus().catch((e) => log(`could not focus`, e));
	if (await askClient(client, message)) {
		return;
	}
	// a page that does not listen (an older build): navigate it the old way
	if (url && !samePage(client.url, url)) {
		log(`tab did not take the click, navigating it to ${url}`);
		await client.navigate(url).catch((e) => log(`could not navigate`, e));
	}
}

sw.addEventListener('notificationclick', function (event: NotificationEvent) {
	event.notification.close();

	const handled = handleNotificationClick(event.notification);
	// started before waitUntil, which throws on a dispatched (untrusted) event:
	// that is how the e2e drives a click, a real one is always trusted
	try {
		event.waitUntil(handled);
	} catch (e) {
		log(`waitUntil refused`, e);
	}
});
