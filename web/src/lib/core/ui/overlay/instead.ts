import type {NavigationService} from '#lib/core/navigation/index.js';

/**
 * Closes one overlay and opens another in its place: a menu, and the window one
 * of its lines opens, where that window is to be alone on the page.
 *
 * NOT `close()` THEN `open()`. Closing gives the entry back by a traversal,
 * which the browser makes later, so an entry pushed at once would be popped in
 * its place. This waits for it.
 */
export function openInstead(
	navigation: Pick<NavigationService, 'subscribe' | 'current'>,
	from: {close(): void},
	to: {open(): void},
): void {
	const token = navigation.current()?.token;
	from.close();
	// it took no entry, so there is none to wait for
	if (token === undefined) return to.open();
	let done = false;
	let stop: (() => void) | undefined;
	stop = navigation.subscribe((location) => {
		if (done || location?.token === token) return;
		done = true;
		stop?.();
		// once everybody has been told where we are, the registry first
		queueMicrotask(() => to.open());
	});
	if (done) stop();
}
