import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {get, writable} from 'svelte/store';
import {
	createPollingStore,
	DEFAULT_MAX_BACKOFF_MS,
	type PollingValue,
} from '#lib/core/connection/polling-store.js';

const INTERVAL = 1000;

/** Subscribe so the svelte start-notifier fires; returns an unsubscribe. */
function activate<T>(store: {subscribe: (r: (v: T) => void) => () => void}) {
	return store.subscribe(() => {});
}

describe('createPollingStore', () => {
	// The store only polls in a browser (see ADR-0002): these tests run in the
	// `server` vitest project, which has no DOM, so declare the global the guard
	// looks for. Mirrors the localStorage mock in TabLeaderService.test.ts.
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('window', {});
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('does not poll off-browser, staying Unloaded', async () => {
		vi.unstubAllGlobals(); // no `window`: a server render
		const fetch = vi.fn(async () => ({value: 1n}));
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});

		const off = activate(store);
		await vi.advanceTimersByTimeAsync(INTERVAL * 5);

		expect(fetch).not.toHaveBeenCalled();
		expect(get(store)).toEqual({step: 'Unloaded'});
		expect(get(store.status)).toEqual({loading: false});
		off();
	});

	it('fetches on first subscribe and loads the payload', async () => {
		const fetch = vi.fn(async () => ({value: 1n}));
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});

		const off = activate(store);
		await vi.waitFor(() =>
			expect((get(store) as PollingValue<{value: bigint}>).step).toBe('Loaded'),
		);
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(get(store)).toEqual({step: 'Loaded', value: 1n});
		off();
	});

	it('repolls on the interval', async () => {
		const fetch = vi.fn(async () => ({value: 1n}));
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const off = activate(store);

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
		await vi.advanceTimersByTimeAsync(INTERVAL);
		expect(fetch).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(INTERVAL);
		expect(fetch).toHaveBeenCalledTimes(3);
		off();
	});

	it('records an error and preserves lastSuccessfulFetch across a later failure', async () => {
		let call = 0;
		const fetch = vi.fn(async () => {
			call++;
			if (call === 2) throw new Error('boom');
			return {value: BigInt(call)};
		});
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const off = activate(store);

		await vi.waitFor(() => expect(get(store.status).loading).toBe(false));
		const afterFirst = get(store.status).lastSuccessfulFetch;
		expect(afterFirst).toBeGreaterThan(0);

		// Second poll fails.
		await vi.advanceTimersByTimeAsync(INTERVAL);
		const status = get(store.status);
		expect(status.error?.message).toBe('boom');
		// preserved, not cleared, on error
		expect(status.lastSuccessfulFetch).toBe(afterFirst);
		off();
	});

	it('keeps the wording of a failure that is not an Error', async () => {
		// THE PLAIN-OBJECT CASE, and it is most of them: viem request errors and
		// raw JSON-RPC payloads are objects, not `Error`s. The old guard here was
		// `err instanceof Error ? err.message : 'fetch failed'`, so the node's own
		// explanation was dropped and every consumer - the RPC-health banner, a
		// diagnostic trace - reported a generic failure for a node that had said
		// exactly what was wrong.
		const fetch = vi.fn(async () => {
			throw {code: -32005, message: 'request rate limited'};
		});
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const off = activate(store);

		await vi.waitFor(() => expect(get(store.status).error).toBeDefined());
		expect(get(store.status).error?.message).toBe('request rate limited');
		// The whole value is still carried, so a console can expand it.
		expect(get(store.status).error?.cause).toEqual({
			code: -32005,
			message: 'request rate limited',
		});
		off();

		// And an object with NO wording still gets the caller's fallback rather
		// than `[object Object]`. Asserted here rather than as its own test
		// because on its own it does not discriminate: the code this replaced
		// returned `fetch failed` for every plain object, so a standalone version
		// passed with the fix deleted and was worth nothing.
		const blank = vi.fn(async () => {
			throw {code: -32603};
		});
		const blankStore = createPollingStore(blank, {fetchInterval: INTERVAL});
		const offBlank = activate(blankStore);
		await vi.waitFor(() => expect(get(blankStore.status).error).toBeDefined());
		expect(get(blankStore.status).error?.message).toBe('fetch failed');
		offBlank();
	});

	it('keeps the error visible while a retry is loading (cleared only on success)', async () => {
		let call = 0;
		let resolveThird: ((v: {value: bigint}) => void) | undefined;
		const fetch = vi.fn(async () => {
			call++;
			if (call === 1) return {value: 1n};
			if (call === 2) throw new Error('boom');
			// Third call: keep it pending so we can observe the loading+error state.
			return new Promise<{value: bigint}>((res) => {
				resolveThird = res;
			});
		});
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const off = activate(store);

		await vi.waitFor(() => expect(get(store.status).loading).toBe(false));
		// Second poll fails -> error set.
		await vi.advanceTimersByTimeAsync(INTERVAL);
		expect(get(store.status).error?.message).toBe('boom');

		// Third poll starts (retry). After one failure the next attempt is scheduled
		// with exponential backoff (min(INTERVAL * 2^1, maxBackoff)); advance past it.
		await vi.advanceTimersByTimeAsync(INTERVAL * 2);
		const retrying = get(store.status);
		expect(retrying.loading).toBe(true);
		expect(retrying.error?.message).toBe('boom'); // not cleared while retrying

		// Retry succeeds -> error cleared.
		resolveThird?.({value: 3n});
		await vi.waitFor(() => expect(get(store.status).loading).toBe(false));
		expect(get(store.status).error).toBeUndefined();
		off();
	});

	it('backs off exponentially on consecutive failures, capped at maxBackoff', async () => {
		const fetch = vi.fn(async () => {
			throw new Error('down');
		});
		const store = createPollingStore(fetch, {
			fetchInterval: INTERVAL,
			maxBackoff: 8 * INTERVAL,
		});
		const off = activate(store);

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
		// after 1 error: interval = min(1000 * 2^1, 8000) = 2000
		await vi.advanceTimersByTimeAsync(2000);
		expect(fetch).toHaveBeenCalledTimes(2);
		// after 2 errors: min(1000 * 2^2, 8000) = 4000
		await vi.advanceTimersByTimeAsync(4000);
		expect(fetch).toHaveBeenCalledTimes(3);
		// after 3 errors: min(1000 * 2^3, 8000) = 8000 (capped)
		await vi.advanceTimersByTimeAsync(8000);
		expect(fetch).toHaveBeenCalledTimes(4);
		off();
	});

	it('does not fetch while a provided source is falsy, and fetches when it becomes truthy', async () => {
		const account = writable<string | undefined>(undefined);
		const fetch = vi.fn(async (addr: string | undefined) => ({addr}));
		const store = createPollingStore(fetch, {
			fetchInterval: INTERVAL,
			source: {store: account},
		});
		const off = activate(store);

		// No source yet -> Unloaded, no fetch.
		expect(fetch).not.toHaveBeenCalled();
		expect(get(store)).toEqual({step: 'Unloaded'});

		account.set('0xabc');
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
		expect(get(store)).toEqual({step: 'Loaded', addr: '0xabc'});
		off();
	});

	it('refetches when the source changes and resets when it goes falsy', async () => {
		const account = writable<string | undefined>('0xa');
		const fetch = vi.fn(async (addr: string | undefined) => ({addr}));
		const store = createPollingStore(fetch, {
			fetchInterval: INTERVAL,
			source: {store: account},
		});
		const off = activate(store);

		await vi.waitFor(() =>
			expect(get(store)).toEqual({step: 'Loaded', addr: '0xa'}),
		);

		account.set('0xb');
		await vi.waitFor(() =>
			expect(get(store)).toEqual({step: 'Loaded', addr: '0xb'}),
		);

		account.set(undefined);
		expect(get(store)).toEqual({step: 'Unloaded'});
		off();
	});

	it('update() forces an immediate refetch and resolves with the value', async () => {
		let n = 0;
		const fetch = vi.fn(async () => ({value: BigInt(++n)}));
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const off = activate(store);

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
		const result = await store.update();
		expect(result).toEqual({step: 'Loaded', value: 2n});
		off();
	});

	it('update() re-reads the source rather than a value cached at construction', async () => {
		// Nothing subscribes here on purpose: only `start()` keeps the cached
		// source in step, so an unsubscribed store still believes the gate was
		// whatever it was when the store was built (falsy, being disconnected).
		// A transaction asking for a fresh value must not be refused on that.
		const gate = writable(false);
		const fetch = vi.fn(async () => ({value: 1n}));
		const store = createPollingStore(fetch, {
			fetchInterval: INTERVAL,
			source: {store: gate},
		});

		gate.set(true);

		expect(await store.update()).toEqual({step: 'Loaded', value: 1n});
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it('update() still refuses to fetch while the source is genuinely falsy', async () => {
		const gate = writable(false);
		const fetch = vi.fn(async () => ({value: 1n}));
		const store = createPollingStore(fetch, {
			fetchInterval: INTERVAL,
			source: {store: gate},
		});

		expect(await store.update()).toEqual({step: 'Unloaded'});
		expect(fetch).not.toHaveBeenCalled();
	});

	it('stops polling after the last subscriber leaves', async () => {
		const fetch = vi.fn(async () => ({value: 1n}));
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const off = activate(store);

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
		off(); // last subscriber gone -> stop()
		await vi.advanceTimersByTimeAsync(INTERVAL * 5);
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	// A deferred fetch: resolves only when the test says so, to hold a fetch in
	// flight across a lifecycle event.
	function deferredFetch() {
		const pending: Array<{
			source: unknown;
			resolve: (v: {value: bigint}) => void;
		}> = [];
		const fetch = vi.fn(
			(source: unknown) =>
				new Promise<{value: bigint}>((resolve) =>
					pending.push({source, resolve}),
				),
		);
		return {fetch, pending};
	}

	it('a fetch in flight when the last subscriber leaves does not write after the reset', async () => {
		// The bug: svelte's `get()` subscribes and leaves at once. On a store
		// nobody else watches that starts a fetch and resets the store, and the
		// fetch then landed AFTER the reset, leaving a `Loaded` its own lifecycle
		// had withdrawn. The next peek read that leftover.
		const {fetch, pending} = deferredFetch();
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});

		expect(get(store)).toEqual({step: 'Unloaded'}); // subscribe + leave
		expect(pending).toHaveLength(1);
		pending[0].resolve({value: 7n});
		await vi.advanceTimersByTimeAsync(0);

		expect(get(store.status).loading).toBe(false);
		// A fresh subscription starts from Unloaded, not from the leftover.
		expect(get(store)).toEqual({step: 'Unloaded'});
	});

	it('a fetch for a previous source does not overwrite the current one', async () => {
		const account = writable<string | undefined>('0xa');
		const {fetch, pending} = deferredFetch();
		const store = createPollingStore(fetch, {
			fetchInterval: INTERVAL,
			source: {store: account},
		});
		const values: unknown[] = [];
		const off = store.subscribe((v) => values.push(v));

		account.set('0xb');
		expect(pending.map((p) => p.source)).toEqual(['0xa', '0xb']);
		pending[1].resolve({value: 2n}); // 0xb first
		pending[0].resolve({value: 1n}); // then the stale 0xa
		await vi.advanceTimersByTimeAsync(0);

		expect(get(store)).toEqual({step: 'Loaded', value: 2n});
		off();
	});

	it('update() resolves with the value it loaded, even if the store was reset meanwhile', async () => {
		const {fetch, pending} = deferredFetch();
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});

		const result = store.update();
		expect(pending).toHaveLength(1);
		// A peek in the meantime: subscribe (another fetch) and leave (reset).
		get(store);
		for (const p of pending) p.resolve({value: 5n});

		expect(await result).toEqual({step: 'Loaded', value: 5n});
	});

	it('is readable by peeking, over and over, on a store nobody subscribes to', async () => {
		// What a funds check does before every send, on an embedded world's
		// signer balance (nothing shows it). Reproduces "every send after the
		// first fails with Could not load balance".
		const fetch = vi.fn(async () => ({value: 3n}));
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		for (let i = 0; i < 3; i++) {
			expect(await store.update()).toEqual({step: 'Loaded', value: 3n});
			get(store);
			await vi.advanceTimersByTimeAsync(0);
		}
	});

	// QA F33, F34. start() and stop() run inside a consumer's subscribe or
	// unsubscribe, which in a Svelte 5 template is the middle of a render: a
	// status emission there is a state write Svelte refuses
	// (`state_unsafe_mutation`). The component-level reproduction is
	// polling-store-switch.svelte.test.ts; these pin the store's contract.
	it('does not notify status subscribers from inside the last unsubscribe', async () => {
		const fetch = vi.fn(async () => ({value: 1n}));
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const seen: Array<{loading: boolean; during: boolean}> = [];
		let during = false;
		const offStatus = store.status.subscribe((s) =>
			seen.push({loading: s.loading, during}),
		);
		const off = activate(store);
		await vi.waitFor(() => expect(get(store).step).toBe('Loaded'));
		seen.length = 0;

		during = true;
		off(); // stop(): resets the status
		during = false;
		expect(seen).toEqual([]);

		await Promise.resolve(); // the owed emission, a microtask later
		expect(seen).toEqual([{loading: false, during: false}]);
		expect(get(store.status)).toEqual({loading: false});
		offStatus();
	});

	it('does not notify status subscribers from inside the first subscribe', async () => {
		const {fetch} = deferredFetch();
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const seen: Array<{loading: boolean; during: boolean}> = [];
		let during = false;
		const offStatus = store.status.subscribe((s) =>
			seen.push({loading: s.loading, during}),
		);
		seen.length = 0;

		during = true;
		const off = activate(store); // start(): the fetch sets loading
		during = false;
		expect(seen).toEqual([]);

		await Promise.resolve();
		expect(seen).toEqual([{loading: true, during: false}]);
		off();
		offStatus();
	});

	it('a restart before the deferred reset lands is not undone by it', async () => {
		const {fetch, pending} = deferredFetch();
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const seen: boolean[] = [];
		const offStatus = store.status.subscribe((s) => seen.push(s.loading));

		const first = activate(store);
		first(); // stop(): a reset is owed
		const second = activate(store); // start() again in the same tick
		await Promise.resolve();

		// One emission, of the state after the restart, not the stale reset.
		expect(seen).toEqual([false, true]);
		expect(get(store.status).loading).toBe(true);

		pending[pending.length - 1].resolve({value: 9n});
		await vi.waitFor(() =>
			expect(get(store)).toEqual({step: 'Loaded', value: 9n}),
		);
		expect(get(store.status).loading).toBe(false);
		second();
		offStatus();
	});

	it('a status read with nobody subscribed is current at once', () => {
		// Deferral is only for subscribers who might be mid-render; a peek with
		// svelte's `get()` must not see a value a microtask stale.
		const {fetch} = deferredFetch();
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const off = activate(store);
		expect(get(store.status).loading).toBe(true);
		off();
		expect(get(store.status).loading).toBe(false);
	});

	it('a first status subscriber collects an emission still owed', async () => {
		const {fetch} = deferredFetch();
		const store = createPollingStore(fetch, {fetchInterval: INTERVAL});
		const offA = store.status.subscribe(() => {});
		const off = activate(store); // loading owed to A
		offA(); // A leaves before the microtask
		let first: boolean | undefined;
		const offB = store.status.subscribe((s) => (first ??= s.loading));
		expect(first).toBe(true);
		off();
		offB();
	});

	it('exposes a sane default max backoff', () => {
		expect(DEFAULT_MAX_BACKOFF_MS).toBe(60_000);
	});
});
