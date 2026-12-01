import {describe, it, expect} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {flushSync} from 'svelte';
import {
	createPollingStore,
	type PollingStore,
} from '#lib/core/connection/polling-store.js';
import Harness from './PollingStoreSwitchHarness.svelte';

/**
 * A component that swaps the polling store it reads must keep rendering.
 *
 * THE BUG THIS PINS (QA F33, F34). mandalas' `/wallet` reads `$nfts` and
 * `$nftsStatus` of a store picked by `$derived(nftsOf(address))`. When the
 * address changed, the template's store subscription left the old store from
 * inside the render, the old store's `stop()` reset its status synchronously,
 * and the template was still subscribed to that status: a state write during
 * a derivation. Svelte 5 throws `state_unsafe_mutation` and the DOM stops
 * updating, so the page stayed on "loading" and the connect modal froze.
 */
function storesWithManualFetch() {
	const pending = new Map<string, (v: {value: string}) => void>();
	const stores = new Map<string, PollingStore<{value: string}>>();
	const storeOf = (key: string) => {
		let store = stores.get(key);
		if (!store) {
			store = createPollingStore(
				() =>
					new Promise<{value: string}>((resolve) => pending.set(key, resolve)),
				{fetchInterval: 60_000},
			);
			stores.set(key, store);
		}
		return store;
	};
	return {storeOf, pending};
}

describe('a component switching polling stores', () => {
	it('keeps rendering after the key changes', async () => {
		const errors: unknown[] = [];
		const onError = (e: ErrorEvent) => errors.push(e.error ?? e.message);
		window.addEventListener('error', onError);
		try {
			const {storeOf, pending} = storesWithManualFetch();
			const screen = await render(Harness, {storeOf, key: 'a'});
			const value = screen.getByTestId('value');

			pending.get('a')!({value: 'A'});
			await expect.element(value).toHaveTextContent('A');

			let thrown: unknown;
			try {
				await screen.rerender({storeOf, key: 'b'});
				flushSync();
			} catch (e) {
				thrown = e;
			}
			expect(thrown).toBeUndefined();

			pending.get('b')!({value: 'B'});
			await expect.element(value).toHaveTextContent('B');
			await expect
				.element(screen.getByTestId('status'))
				.toHaveTextContent('idle');

			// And back: a store that was stopped restarts cleanly.
			await screen.rerender({storeOf, key: 'a'});
			pending.get('a')!({value: 'A again'});
			await expect.element(value).toHaveTextContent('A again');
			expect(errors).toEqual([]);
		} finally {
			window.removeEventListener('error', onError);
		}
	});
});
