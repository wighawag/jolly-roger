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
	awaitingSignIn,
	createSyncPreference,
	signedInDataSecret,
	type AccountDataSync,
} from '../../../src/lib/account/sync';
import type {TypedDeployments} from '../../../src/lib/core/connection/types';

/**
 * The sync seam against the REAL local storage and the default adapter (hence
 * the browser project): no store before the sign-in, the account's data secret
 * reaching the service after it, and local storage encrypted with a key from
 * that secret whether or not the account syncs. And the moments the store is
 * rebuilt: sign-in, the user's opt-out, and a connection back short of it.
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
	it('waits for the sign-in, then encrypts what it stores, synced or not', async () => {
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
				syncAvailable: true,
				requireSignIn: true,
			}),
			dataSecretOf: (address) => signedInDataSecret(get(connection), address),
			awaitingSignIn: awaitingSignIn({
				account,
				connection,
				requireSignIn: true,
			}),
			deployments,
			clock,
			scopeAddress: SCOPE,
			sync: server.sync,
		});
		const stop = accountData.subscribe(() => {});
		const lifecycle: unknown[] = [];
		const stopLifecycle = accountData.lifecycle$.subscribe((l) =>
			lifecycle.push(l),
		);
		try {
			// Before sign-in: no store, the data waits for the sign-in.
			expect(get(accountData.lifecycle$)).toEqual({
				status: 'loading',
				account: ACCOUNT,
				awaiting: 'sign-in',
			});
			expect(accountData.isReady()).toBe(false);
			expect(server.keys).toEqual([]);

			// Sign-in: the store is built with the secret, and syncs.
			connection.set({
				step: 'SignedIn',
				account: {address: ACCOUNT, dataSecret: SECRET},
			});
			await vi.waitFor(() => expect(server.keys).toEqual([SECRET]));
			await accountData.ready();
			expect(get(accountData.lifecycle$)).toEqual({
				status: 'ready',
				account: ACCOUNT,
			});
			accountData.addOperationFromTrackedTransaction(transaction(1));
			await accountData.get()!.persisted();

			// Stored encrypted: the ledger's reader, without the account, sees
			// an encrypted list of this account and reads nothing from it.
			const key = `__private__31337_0xgenesis_${SCOPE}_${ACCOUNT}`;
			expect(localStorage.getItem(key)!.startsWith('enc:')).toBe(true);
			const stored = readAllStoredOperations({
				deployments,
				scopeAddress: SCOPE,
			});
			expect(stored).toEqual({
				operations: [],
				complete: true,
				encrypted: [ACCOUNT],
			});

			// Opt-out: rebuilt local-only, still encrypted, the data still there.
			const synced = accountData.get();
			preference.set(ACCOUNT, false);
			await vi.waitFor(() => expect(accountData.get()).not.toBe(synced));
			await vi.waitFor(async () => {
				await accountData.ready();
				expect(Object.keys(accountData.read()!.operations)).toHaveLength(1);
			});
			accountData.addOperationFromTrackedTransaction(transaction(2));
			await accountData.get()!.persisted();
			expect(localStorage.getItem(key)!.startsWith('enc:')).toBe(true);
			expect(server.keys).toEqual([SECRET]);

			// A reload without the sign-in: nothing reads it.
			connection.set({step: 'WalletConnected', account: {address: ACCOUNT}});
			await vi.waitFor(() =>
				expect(get(accountData.lifecycle$)).toEqual({
					status: 'loading',
					account: ACCOUNT,
					awaiting: 'sign-in',
				}),
			);
			expect(accountData.read()).toBeUndefined();
			expect(localStorage.getItem(key)!.startsWith('enc:')).toBe(true);
			expect(
				lifecycle.some((l) => (l as {status: string}).status === 'error'),
			).toBe(false);
		} finally {
			stopLifecycle();
			stop();
			localStorage.clear();
		}
	});

	it('reads a record stored in the clear before, and encrypts it at sign-in', async () => {
		localStorage.clear();
		const key = `__private__31337_0xgenesis_${SCOPE}_${ACCOUNT}`;
		const account = writable<`0x${string}` | undefined>(ACCOUNT);
		const connection = writable<unknown>({
			step: 'WalletConnected',
			account: {address: ACCOUNT},
		});
		function open(requireSignIn: boolean) {
			const accountData = createAccountData({
				accountStore: accountDataOwner({
					account,
					connection,
					enabled: writable(() => true),
					syncAvailable: false,
					requireSignIn,
				}),
				dataSecretOf: (address) => signedInDataSecret(get(connection), address),
				deployments,
				clock,
				scopeAddress: SCOPE,
			});
			return {accountData, stop: accountData.subscribe(() => {})};
		}

		// Written in the clear, as a build before this one did.
		const before = open(false);
		await before.accountData.ready();
		before.accountData.addOperationFromTrackedTransaction(transaction(5));
		await before.accountData.get()!.persisted();
		before.stop();
		expect(localStorage.getItem(key)!.startsWith('enc:')).toBe(false);

		connection.set({
			step: 'SignedIn',
			account: {address: ACCOUNT, dataSecret: SECRET},
		});
		const after = open(true);
		try {
			await after.accountData.ready();
			expect(Object.keys(after.accountData.read()!.operations)).toHaveLength(1);
			expect(localStorage.getItem(key)!.startsWith('enc:')).toBe(true);
		} finally {
			after.stop();
			localStorage.clear();
		}
	});
});
