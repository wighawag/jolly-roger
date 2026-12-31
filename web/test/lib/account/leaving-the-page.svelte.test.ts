import {describe, it, expect, vi} from 'vitest';
import {writable} from 'svelte/store';
import type {Schema, SyncAdapter, SyncOptions} from 'synqable';
import {createAccountData} from '../../../src/lib/account/AccountData';
import {
	ALICE,
	SCOPE,
	clock,
	controlledStorage,
	deployments,
	trackedTransaction,
} from './account-data-harness';

/**
 * LEAVING THE PAGE WITH ACCOUNT DATA NOT SENT YET, asked of the browser itself
 * (hence the browser project): a real cancelable `beforeunload`. That it still
 * asks while a transaction is being sent is `e2e/tests/escape-hatch.e2e.ts`.
 */

const SECRET = `0x${'5e'.repeat(32)}` as const;

function browserAsks(): boolean {
	const event = new Event('beforeunload', {cancelable: true});
	window.dispatchEvent(event);
	return event.defaultPrevented;
}

/** An account whose changes are saved here, and sent only in a minute. */
async function sentLater(options?: SyncOptions) {
	const storage = controlledStorage();
	const accountData = createAccountData({
		accountStore: writable({owner: ALICE, privateKey: SECRET}),
		deployments,
		clock,
		scopeAddress: SCOPE,
		storageAdapter: storage.adapter,
		sync: {
			adapterFactory:
				<S extends Schema>() =>
				(): SyncAdapter<S> => ({
					pull: async () => ({success: true, data: null, counter: 0n}),
					push: async () => ({success: true}),
				}),
			options: {debounceMs: 60_000, intervalMs: 0, ...options},
		},
	});
	const stop = accountData.subscribe(() => {});
	await accountData.ready();
	const store = accountData.get()!;
	let pending = false;
	const stopStatus = store.syncStatus$.subscribe(
		(status) => (pending = status.hasPendingSync),
	);
	return {
		storage,
		accountData,
		store,
		pending: () => pending,
		stop() {
			stopStatus();
			stop();
		},
	};
}

describe('leaving the page', () => {
	it('asks nothing for a change that is saved here and not sent yet', async () => {
		const d = await sentLater();
		try {
			d.accountData.addOperationFromTrackedTransaction(
				trackedTransaction(ALICE, 1),
			);
			await d.store.persisted();
			expect(d.pending()).toBe(true);
			expect(browserAsks()).toBe(false);
		} finally {
			d.stop();
		}
	});

	it("asks for it when the service's options say so", async () => {
		const d = await sentLater({askBeforeLeaving: true});
		try {
			d.accountData.addOperationFromTrackedTransaction(
				trackedTransaction(ALICE, 1),
			);
			await d.store.persisted();
			expect(d.pending()).toBe(true);
			expect(browserAsks()).toBe(true);
			await d.store.syncNow();
			expect(browserAsks()).toBe(false);
		} finally {
			d.stop();
		}
	});

	it('asks while a change is not on this device yet, whatever they say', async () => {
		const d = await sentLater();
		try {
			d.storage.holdSaves();
			d.accountData.addOperationFromTrackedTransaction(
				trackedTransaction(ALICE, 1),
			);
			expect(browserAsks()).toBe(true);
			d.storage.releaseSaves();
			await vi.waitFor(() => expect(browserAsks()).toBe(false));
		} finally {
			d.stop();
		}
	});
});
