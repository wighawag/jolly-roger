/**
 * AN INDEX THAT STOPPED, AND WHAT IS DONE ABOUT IT. etherfold stops for good on
 * what waiting cannot repair (a store refusing a write, a source it cannot fold),
 * and the page then shows what was indexed before, for ever. A start from
 * scratch, which is what a reload of the page does, often gets past it: so the
 * page starts the index again by itself, a few times and further and further
 * apart, and a player who still has none after that is told.
 */
import {derived, writable, type Readable} from 'svelte/store';

/** How long after each stop the index is started again. After the last, it is not. */
export const RESTART_AFTER_MS: readonly number[] = [1_000, 10_000, 60_000];

/** An index that has run this long since it was started again starts its count over. */
export const RESTARTS_FORGOTTEN_AFTER_MS = 10 * 60_000;

/** How often a stopped index may be started again, and when. */
export function createRestarts(now: () => number = Date.now) {
	let used = 0;
	let last = 0;
	return {
		/** How long to wait before starting it again, or `undefined`: enough. */
		next(): number | undefined {
			if (used > 0 && now() - last >= RESTARTS_FORGOTTEN_AFTER_MS) used = 0;
			const wait = RESTART_AFTER_MS[used];
			if (wait === undefined) return undefined;
			used++;
			last = now() + wait;
			return wait;
		},
	};
}

const given = writable(0);

/**
 * Whether an index of this tab stopped and is not started again any more: what
 * the app's bar (`#lib/ui/index-stopped/IndexStoppedBanner.svelte`) tells.
 */
export const indexStopped: Readable<boolean> = derived(given, (n) => n > 0);

/** One of this tab's indexes stopped for good; returns the word that it is over (closed: the page left, or its gate shut). */
export function sayIndexStopped(): () => void {
	let said = true;
	given.update((n) => n + 1);
	return () => {
		if (!said) return;
		said = false;
		given.update((n) => n - 1);
	};
}
