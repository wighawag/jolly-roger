import {describe, it, expect, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import type {Schema, SyncAdapter} from 'synqable';
import {
	createAccountData,
	readAllStoredOperations,
	type TransactionMetadata,
} from '../../../src/lib/account/AccountData';
import {
	accountDataOwner,
	createSyncPreference,
	type AccountDataSync,
} from '../../../src/lib/account/sync';
import type {TypedDeployments} from '../../../src/lib/core/connection/types';

/**
 * The sync seam against the REAL local storage and the default adapter (hence
 * the browser project): the account's data secret reaches the store, and local
 * storage must stay readable without it, since the in-flight ledger reads it
 * before sign-in (`readAllStoredOperations`). And the two moments the store is
 * rebuilt: sign-in (the address, then the account with its secret) and the
 * user's opt-out.
 */

const ACCOUNT = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266' as const;
const SCOPE = '0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0' as const;
const SECRET = `0x${'5e'.repeat(32)}` as const;
const deployments = {
	chain: {id: 31337, genesisHash: '0xgenesis'},
} as unknown as TypedDeployments;

let nextNow = 1000;
const clock = {now: () => ++nextNow} as never;

function transaction(nonce: number) {
	return {
		hash: `0x${nonce.toString(16).padStart(64, '0')}` as `0x${string}`,
		from: ACCOUNT,
		nonce,
		broadcastTimestampMs: 1000,
		metadata: {
			type: 'functionCall',
			functionName: 'setMessage',
			args: [],
		} as unknown as TransactionMetadata,
	} as never;
}

/** A sync server in memory, counting what it is asked. */
function memoryServer() {
	const records = new Map<string, {data: unknown; counter: bigint}>();
	const keys: (string | undefined)[] = [];
	const sync: AccountDataSync = {
		adapterFactory:
			<S extends Schema>() =>
			(privateKey?: `0x${string}`): SyncAdapter<S> => {
				keys.push(privateKey);
				return {
					async pull(account: `0x${string}`) {
						const record = records.get(account);
						return {
							success: true,
							data: record ? (structuredClone(record.data) as never) : null,
							counter: record?.counter ?? 0n,
						};
					},
					async push(account: `0x${string}`, data: unknown, counter: bigint) {
						const current = records.get(account)?.counter ?? 0n;
						if (counter <= current) {
							return {success: false, currentCounter: current, error: 'stale'};
						}
						records.set(account, {data: structuredClone(data), counter});
						return {success: true, currentCounter: counter};
					},
				} as SyncAdapter<S>;
			},
		options: {debounceMs: 0, intervalMs: 0, retryBackoffMs: 10},
	};
	return {records, keys, sync};
}

describe('the sync seam, on real local storage', () => {
	it('keeps local storage readable without the secret, and pushes what was there before sign-in', async () => {
		localStorage.clear();
		const server = memoryServer();
		const account = writable<`0x${string}` | undefined>(ACCOUNT);
		const connection = writable<unknown>({
			step: 'WalletConnected',
			account: {address: ACCOUNT},
		});
		const preference = createSyncPreference(localStorage);
		const accountData = createAccountData({
			accountStore: accountDataOwner({
				account,
				connection,
				enabled: preference.enabled,
			}),
			deployments,
			clock,
			scopeAddress: SCOPE,
			sync: server.sync,
		});
		const stop = accountData.subscribe(() => {});
		try {
			// Before sign-in: local only, no service asked.
			await accountData.ready();
			accountData.addOperationFromTrackedTransaction(transaction(1));
			await accountData.get()!.persisted();
			expect(server.keys).toEqual([]);

			// Sign-in: the store is rebuilt with the secret, keeps what it had,
			// and pushes it.
			connection.set({
				step: 'SignedIn',
				account: {address: ACCOUNT, dataSecret: SECRET},
			});
			await vi.waitFor(() => expect(server.keys).toEqual([SECRET]));
			await accountData.ready();
			expect(Object.keys(accountData.read()!.operations)).toHaveLength(1);
			accountData.addOperationFromTrackedTransaction(transaction(2));
			await accountData.get()!.persisted();
			await accountData.get()!.syncNow();
			await vi.waitFor(() => {
				const pushed = server.records.get(ACCOUNT)?.data as
					{data: {operations: object}} | undefined;
				expect(Object.keys(pushed?.data.operations ?? {})).toHaveLength(2);
			});

			// Local storage stayed in the clear: the ledger's reader, which has
			// no account and no key, reads both operations.
			const stored = readAllStoredOperations({
				deployments,
				scopeAddress: SCOPE,
			});
			expect(stored.complete).toBe(true);
			expect(
				stored.operations.flatMap((ops) => Object.values(ops)),
			).toHaveLength(2);

			// Opt-out: rebuilt local-only, the data still there, nothing pushed.
			const pushedBefore = server.records.get(ACCOUNT)?.counter;
			const synced = accountData.get();
			preference.set(ACCOUNT, false);
			expect(get(preference.enabled)(ACCOUNT)).toBe(false);
			// A store of its own, rebuilt without the secret.
			await vi.waitFor(() => expect(accountData.get()).not.toBe(synced));
			await vi.waitFor(async () => {
				await accountData.ready();
				expect(Object.keys(accountData.read()!.operations)).toHaveLength(2);
			});
			accountData.addOperationFromTrackedTransaction(transaction(3));
			await accountData.get()!.persisted();
			// Past the push's debounce (0 here): a store still syncing would have
			// pushed by now.
			await new Promise((r) => setTimeout(r, 100));
			expect(server.records.get(ACCOUNT)?.counter).toBe(pushedBefore);
			expect(server.keys).toEqual([SECRET]);
		} finally {
			stop();
			localStorage.clear();
		}
	});
});
