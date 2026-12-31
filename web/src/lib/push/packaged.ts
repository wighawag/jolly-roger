/**
 * PUSH IN A PACKAGED APP (`pnpm app`, pagurus): the shell in the place of the
 * service worker, which an app does not have.
 *
 * `pushRegistration()` of `@pagurus/client` is shaped like a service worker's
 * registration, so the push client takes it as one (`worker`), and the server
 * is given an ordinary Web Push subscription. What a worker does around it is
 * here: a tapped notification is a click like the worker's (`clicks`, which
 * the app follows as it follows the worker's), a message that comes with the
 * app in front is shown in the app, and an address the system changed is
 * registered again (`follow`).
 *
 * Which apps have push is the shell's to say, not this module's: Android's do
 * when they are packaged with pagurus's `push` module (`pagurus.json`), the
 * others not yet. `supported` says which, and the page then says so.
 *
 * Process-scoped, as the worker it stands for (`#lib/index.js` makes it). On a
 * website there is none (undefined).
 */
import {get, writable, type Readable} from 'svelte/store';
import {
	pushRegistration as shellPushRegistration,
	shell,
	type PushRegistration as ShellPush,
} from '@pagurus/client';
import {
	createNotificationClicks,
	type NotificationClicks,
} from '#lib/core/service-worker/notification-click.js';
import type {NotificationToAdd} from '#lib/core/notifications/index.js';
import type {PushRegistration, PushServiceWorker} from './registration';

export type PackagedPush = {
	/** the shell's registration, `'unavailable'` where the app has no push */
	worker: Readable<PushServiceWorker>;
	/** whether the app has push; true until the shell has answered (`worker` is undefined then) */
	supported(): boolean;
	permission(): NotificationPermission | undefined;
	/** messages arrive while the app runs, and not when it is closed */
	onlyWhileOpen(): boolean;
	/** how the account's list names this app */
	label: string;
	/** the tapped notifications, as the worker's clicks */
	clicks: NotificationClicks;
	/** Keeps `registration` right when the system changes something. Returns the undo. */
	follow(registration: PushRegistration): () => void;
};

/**
 * How long this app may be unknown to the push server, at an address that did
 * not change, before that is taken for the user's own doing ("Remove" on another
 * device). The server also forgets an address the push service has given up, and
 * answers the same for both, but then the shell gets the app another one: within
 * seconds of a start, or at its last retry, two and a half minutes later.
 */
export const REMOVED_AFTER_MS = 300_000;

const SYSTEMS: Record<string, string> = {
	android: 'Android',
	ios: 'iPhone or iPad',
	linux: 'Linux',
	macos: 'macOS',
	windows: 'Windows',
};

export function createPackagedPush(
	environment: {
		/** follow a URL in place (`#lib/kit`'s) */
		navigateTo: (url: string) => void;
		/** show a message in the app, given what the push said it with (`data` names its recipient) */
		show: (notification: NotificationToAdd, data: unknown) => void;
		currentHref?: () => string;
	},
	/** the shell, a parameter for the tests */
	inShell: {
		platform: string;
		push: () => Promise<ShellPush | undefined>;
	} | null = thisShell(),
): PackagedPush | undefined {
	if (!inShell) return undefined;

	const worker = writable<PushServiceWorker>(undefined);
	let push: ShellPush | undefined;
	const {clicks, take} = createNotificationClicks({
		navigateTo: environment.navigateTo,
		currentHref: environment.currentHref ?? (() => location.href),
	});

	// The client asks what it wants of the registration it is given, so an app
	// without push gives it none.
	const offer = () =>
		worker.set(
			push && push.support.when !== 'none'
				? // the push client only uses its `pushManager`
					(push as unknown as ServiceWorkerRegistration)
				: 'unavailable',
		);

	const ready = inShell.push().then((answered) => {
		push = answered;
		// from the start: a tap that opened the app is waiting
		push?.onClick(take);
		push?.onPush(({notification: {title, body, url, data}}) => {
			environment.show(
				{
					title,
					body,
					// a tap on the card is a tap on the notification
					...(url
						? {action: {label: 'ok', command: () => take({url, data})}}
						: {}),
				},
				data,
			);
		});
		offer();
	});

	return {
		worker: {subscribe: worker.subscribe},
		supported: () =>
			get(worker) === undefined || (!!push && push.support.when !== 'none'),
		permission: () => push?.permission,
		onlyWhileOpen: () => push?.support.when === 'running',
		label: `The app on ${SYSTEMS[inShell.platform] ?? inShell.platform}`,
		clicks,

		follow(registration) {
			const stops: (() => void)[] = [];
			let stopped = false;
			void ready.then(() => {
				if (stopped || !push) return;
				const shellPush = push;
				let stop = () => {};
				// The shell tells of a changed address until the listener succeeds: at
				// each start and return to the app, and to a listener that is new. So
				// one that failed listens again when what it lacked may be there. (No
				// other listener before it: one that left the change alone would have
				// it taken for done.)
				let renewing = false;
				let changed = false; // and not registered again yet
				let again = false;
				const listen = () => {
					if (stopped) return;
					// the shell tells nobody new while it waits for an answer
					if (renewing) {
						again = true;
						return;
					}
					stop();
					stop = shellPush.onChange(async ({oldSubscription}) => {
						if (!oldSubscription?.endpoint) {
							// the permission or the support changed
							offer();
							registration.refresh();
							return;
						}
						renewing = changed = true;
						again = false;
						let failed = true;
						try {
							await registration.renew(oldSubscription.endpoint);
							failed = changed = false;
						} finally {
							renewing = false;
							// once the shell has heard of the failure
							if (failed && again) setTimeout(listen);
						}
					});
				};
				// it knows its account only while subscribed, and no view may be open
				let unknown: string | undefined;
				let timer: ReturnType<typeof setTimeout> | undefined;
				stops.push(
					registration.subscribe(($registration) => {
						const now =
							$registration.status === 'unregistered' &&
							!$registration.busy &&
							!$registration.error
								? $registration.subscriptionId
								: undefined;
						if (now === unknown) return;
						unknown = now;
						clearTimeout(timer);
						if (!now) return;
						const wait = () => {
							const due = Date.now() + REMOVED_AFTER_MS;
							timer = setTimeout(() => {
								// much too late: the page was frozen, and the shell with it,
								// so nobody has asked for the address meanwhile
								if (Date.now() > due + 10_000) wait();
								else if (!changed) registration.forget();
							}, REMOVED_AFTER_MS);
						};
						wait();
					}),
					() => clearTimeout(timer),
				);
				listen();
				let first = true;
				stops.push(
					() => stop(),
					// an account signed in: its registration can be renewed now
					registration.account.subscribe(($account) => {
						// (once the registration has heard of it too)
						if (!first && $account) queueMicrotask(listen);
						first = false;
					}),
				);
				if (typeof window !== 'undefined') {
					window.addEventListener('online', listen);
					stops.push(() => window.removeEventListener('online', listen));
				}
			});
			return () => {
				stopped = true;
				for (const stop of stops) stop();
			};
		},
	};
}

function thisShell() {
	const found = shell();
	return (
		found && {platform: found.platform, push: () => shellPushRegistration()}
	);
}
