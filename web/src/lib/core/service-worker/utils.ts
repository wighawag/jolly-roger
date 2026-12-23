import {logs} from 'named-logs';

const logger = logs('service-worker');

/**
 * Ask the browser whether there is a newer worker, and take its refusal: with no
 * network, or once the browser dropped the registration (a first install that
 * failed), `update()` rejects. Nobody awaits a check, so an answer not taken here
 * is an uncaught error in the page. With the network back the next check asks
 * again; a dropped registration is made again by the page's next load.
 */
async function checkForUpdate(registration: ServiceWorkerRegistration) {
	try {
		await registration.update();
	} catch (error) {
		logger.debug(`could not check for an update`, error);
	}
}

export function handleAutomaticUpdate(
	registration: ServiceWorkerRegistration,
	intervals: {idle: number; checks: number},
): NodeJS.Timeout {
	let lastFocusTime = performance.now();
	function wakeup(evt?: Event) {
		const timePassed = performance.now();
		if (timePassed - lastFocusTime > intervals.idle) {
			checkForUpdate(registration);
		}
		// we reset the time each time we wake up
		// the idea here is that we do not want to bother users while they are actively using the app
		lastFocusTime = timePassed;
	}
	['focus', 'pointerdown'].forEach((evt) =>
		window.addEventListener(evt, wakeup),
	);

	// Installed-PWA update trigger.
	// An installed PWA is a SPA (hash/client-side routing) and almost never
	// issues a `mode: 'navigate'` request, so the service worker's
	// "skipWaiting on navigate" trick (see src/service-worker/index.ts) never
	// fires and a waiting worker is never surfaced. The idle-gated `wakeup`
	// above also rarely passes right after a relaunch, so the update banner
	// never appears. Force an explicit update check on launch and every time
	// the app becomes visible (relaunch / tab re-show) so the manual update
	// popup can actually be shown.
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') {
			checkForUpdate(registration);
		}
	});
	// also check immediately on registration
	checkForUpdate(registration);

	// We still trigger an update check every so often.
	// TODO: use a smarter interval/backoff for service-worker update checks.
	return setInterval(() => checkForUpdate(registration), intervals.checks);
}

// taken from: https://stackoverflow.com/a/50535316
// with one adjustment: an install only counts as an available UPDATE when the
// page is already controlled by a previous worker. On the very first visit the
// first worker also passes through the 'installed' state, but that is an
// initial install, not an update; reporting it would show a spurious
// "Update Available" notice on every first load.
export function listenForWaitingServiceWorker(
	registration: ServiceWorkerRegistration,
	callback: (reg: ServiceWorkerRegistration) => void,
) {
	function awaitStateChange() {
		if (registration.installing) {
			registration.installing.addEventListener('statechange', function () {
				if (this.state === 'installed' && navigator.serviceWorker.controller)
					callback(registration);
			});
		}
	}
	if (!registration) {
		return;
	}
	if (registration.waiting) {
		return callback(registration);
	}
	if (registration.installing) {
		awaitStateChange();
	} else {
		registration.addEventListener('updatefound', awaitStateChange);
	}
}
