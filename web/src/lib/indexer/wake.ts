/**
 * WHEN AN INDEXED STORE WAKES ITS HOST: a game's switch, one option of
 * `createIndexed` (`wake`).
 *
 * - `'each-head'` (the default): every head the chain announces (`./heads.ts`)
 *   wakes the host at once, so the indexed state follows every block. For a
 *   game that reads its board from the indexer and needs it reactive.
 * - `'on-demand'`: the app wakes it itself (`IndexedStore.wake()`), where its
 *   own unit of play ends (template-commit-reveal: the end of a cycle), so the
 *   fold takes a whole burst of blocks in one go: on a Pixel 8a a heavy cycle
 *   of 14 blocks costs 15 ms folded once against 84 block by block in memory
 *   (a world's default store), 103 against 259 on IndexedDB, where the burst
 *   is one transaction (etherfold
 *   `docs/spikes/what-the-fold-costs-to-write-on-a-phone/`). A
 *   BACKSTOP keeps the board from ever waiting on a hook that is missing or
 *   late: announced heads still wake the host, once the chain has been quiet
 *   for `idleMs` or at the latest `maxWaitMs` after the first head nobody
 *   woke it for, both well under etherfold's 4 s rest at the tip.
 * - `false`: announced heads are ignored, and the host polls with its rest
 *   (the app may still call `wake()`).
 *
 * A chain nobody announces (any remote RPC) is polled with its rest whatever
 * the choice: this only decides what a head of a chain in the tab does.
 */

export type WakeMode = 'each-head' | 'on-demand' | false;

/** The on-demand backstop, in milliseconds. */
export type WakeBackstop = {idleMs: number; maxWaitMs: number};

export const DEFAULT_WAKE_BACKSTOP: WakeBackstop = {
	idleMs: 500,
	maxWaitMs: 2000,
};

export type WakePolicy = {
	/** A head was announced. */
	head(): void;
	/** The app asks for a fold now. */
	demand(): void;
	/** Forget pending timers: nothing is woken after this. */
	stop(): void;
};

type Timers = {
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
};

/** The policy that turns heads and demands into wakes (`wake`), for one mode. */
export function createWakePolicy(
	mode: WakeMode,
	wake: () => void,
	options: {backstop?: WakeBackstop; timers?: Timers} = {},
): WakePolicy {
	const backstop = options.backstop ?? DEFAULT_WAKE_BACKSTOP;
	const timers: Timers = options.timers ?? {
		setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
		clearTimeout: (handle) =>
			globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
	};
	let stopped = false;
	let idle: unknown;
	let latest: unknown;

	function clear(): void {
		if (idle !== undefined) timers.clearTimeout(idle);
		if (latest !== undefined) timers.clearTimeout(latest);
		idle = undefined;
		latest = undefined;
	}

	function fire(): void {
		clear();
		if (!stopped) wake();
	}

	return {
		head() {
			if (stopped || mode === false) return;
			if (mode === 'each-head') {
				wake();
				return;
			}
			// on-demand: the backstop, restarted by each head, bounded by the first
			if (idle !== undefined) timers.clearTimeout(idle);
			idle = timers.setTimeout(fire, backstop.idleMs);
			if (latest === undefined) {
				latest = timers.setTimeout(fire, backstop.maxWaitMs);
			}
		},
		demand() {
			fire();
		},
		stop() {
			stopped = true;
			clear();
		},
	};
}
