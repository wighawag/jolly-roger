import {describe, it, expect, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import type {Schema, SyncAdapter} from 'synqable';
import {createAccountData} from '../../../src/lib/account/AccountData';
import {
	accountDataOwner,
	awaitingSignIn,
	createSyncPreference,
	type AccountDataScope,
	type AccountDataSync,
} from '../../../src/lib/account/sync';
import {
	ALICE,
	BOB,
	SCOPE,
	clock,
	controlledStorage,
	deployments,
	trackedTransaction,
} from './account-data-harness';

/**
 * The sync SEAM of the account data: a sync service is handed in by the
 * composition root (`with/sync` hands waxdb), and the account's data secret
 * (connect's `account.dataSecret`) is the root the service derives its keys
 * from. With no service, or before sign-in, the account data is what it always
 * was: local storage, keyed by the address.
 */

const SECRET = `0x${'5e'.repeat(32)}` as const;

/** A sync server in memory, with waxdb's rule: a push must raise the counter. */
function memoryServer() {
	const records = new Map<string, {data: unknown; counter: bigint}>();
	const calls = {pulls: 0, pushes: 0};
	return {
		records,
		calls,
		adapter<S extends Schema>(): SyncAdapter<S> {
			return {
				async pull(account: `0x${string}`) {
					calls.pulls++;
					const record = records.get(account);
					return {
						success: true,
						data: record ? (structuredClone(record.data) as never) : null,
						counter: record?.counter ?? 0n,
					};
				},
				async push(account: `0x${string}`, data: unknown, counter: bigint) {
					calls.pushes++;
					const current = records.get(account)?.counter ?? 0n;
					if (counter <= current) {
						return {success: false, currentCounter: current, error: 'stale'};
					}
					records.set(account, {data: structuredClone(data), counter});
					return {success: true, currentCounter: counter};
				},
			} as SyncAdapter<S>;
		},
	};
}

function syncThrough(server: ReturnType<typeof memoryServer>) {
	const seen: {scope: AccountDataScope; privateKey: string | undefined}[] = [];
	const sync: AccountDataSync = {
		adapterFactory: (scope) => (privateKey) => {
			seen.push({scope, privateKey});
			return server.adapter();
		},
		options: {debounceMs: 0, intervalMs: 0, retryBackoffMs: 10},
	};
	return {sync, seen};
}

function device(
	owner: Parameters<typeof createAccountData>[0]['accountStore'],
	sync: AccountDataSync | undefined,
) {
	const storage = controlledStorage();
	const accountData = createAccountData({
		accountStore: owner,
		deployments,
		clock,
		scopeAddress: SCOPE,
		storageAdapter: storage.adapter,
		sync,
	});
	const stop = accountData.subscribe(() => {});
	return {storage, accountData, stop};
}

describe('the account data with a sync service', () => {
	it('syncs an account that carries its data secret, through the service', async () => {
		const server = memoryServer();
		const {sync, seen} = syncThrough(server);
		const signedIn = () => writable({owner: ALICE, privateKey: SECRET});
		const a = device(signedIn(), sync);
		const b = device(signedIn(), sync);
		try {
			await a.accountData.ready();
			a.accountData.addOperationFromTrackedTransaction(
				trackedTransaction(ALICE, 7),
			);
			await a.accountData.get()!.syncNow();
			await vi.waitFor(() => expect(server.records.has(ALICE)).toBe(true));

			await b.accountData.ready();
			await b.accountData.get()!.syncNow();
			await vi.waitFor(() =>
				expect(Object.values(b.accountData.read()!.operations)).toHaveLength(1),
			);
			// The service was handed the root, and the deployment the data is of.
			expect(seen[0]).toEqual({
				scope: {
					chainId: 31337,
					genesisHash: '0xgenesis',
					scopeAddress: SCOPE,
				},
				privateKey: SECRET,
			});
		} finally {
			a.stop();
			b.stop();
		}
	});

	it('does not sync an account known by its address only (not signed in)', async () => {
		const server = memoryServer();
		const {sync, seen} = syncThrough(server);
		const a = device(writable(ALICE), sync);
		try {
			await a.accountData.ready();
			a.accountData.addOperationFromTrackedTransaction(
				trackedTransaction(ALICE, 1),
			);
			await a.accountData.get()!.persisted();
			expect(seen).toEqual([]);
			expect(server.calls).toEqual({pulls: 0, pushes: 0});
		} finally {
			a.stop();
		}
	});

	it('without a service, ignores the secret: local storage, as before', async () => {
		const a = device(writable({owner: ALICE, privateKey: SECRET}), undefined);
		try {
			await a.accountData.ready();
			a.accountData.addOperationFromTrackedTransaction(
				trackedTransaction(ALICE, 2),
			);
			await a.accountData.get()!.persisted();
			// Saved through the storage alone, nothing asked of a service.
			const [stored] = a.storage.saved.values() as Iterable<{
				data: {operations: object};
			}>;
			expect(Object.values(stored.data.operations)).toHaveLength(1);
		} finally {
			a.stop();
		}
	});
});

describe('accountDataOwner', () => {
	function setup(initial: {
		account: `0x${string}` | undefined;
		connection: unknown;
		enabled?: boolean;
		syncAvailable?: boolean;
		requireSignIn?: boolean;
	}) {
		const account = writable<`0x${string}` | undefined>(initial.account);
		const connection = writable(initial.connection);
		const enabled = writable((_: `0x${string}`) => initial.enabled ?? true);
		const owner = accountDataOwner({
			account,
			connection,
			enabled,
			syncAvailable: initial.syncAvailable ?? true,
			requireSignIn: initial.requireSignIn ?? true,
		});
		const awaiting = awaitingSignIn({
			account,
			connection,
			requireSignIn: initial.requireSignIn ?? true,
		});
		return {account, connection, enabled, owner, awaiting};
	}
	const signedIn = (address: string, dataSecret?: string) => ({
		step: 'SignedIn',
		account: {address, dataSecret},
	});

	it('is the account and its data secret once signed in, when it syncs', () => {
		const {owner, awaiting} = setup({
			account: ALICE,
			connection: signedIn(ALICE, SECRET),
		});
		expect(get(owner)).toEqual({owner: ALICE, privateKey: SECRET});
		expect(get(awaiting)).toBeUndefined();
	});

	it('is nothing before sign-in, and the account awaits it', () => {
		const {owner, awaiting, connection} = setup({
			account: ALICE,
			connection: {step: 'WalletConnected', account: {address: ALICE}},
		});
		expect(get(owner)).toBeUndefined();
		expect(get(awaiting)).toBe(ALICE);
		connection.set(signedIn(ALICE, SECRET));
		expect(get(owner)).toEqual({owner: ALICE, privateKey: SECRET});
		expect(get(awaiting)).toBeUndefined();
	});

	it('is the address alone before sign-in where the app does not sign in', () => {
		const {owner, awaiting} = setup({
			account: ALICE,
			connection: {step: 'WalletConnected', account: {address: ALICE}},
			requireSignIn: false,
		});
		expect(get(owner)).toBe(ALICE);
		expect(get(awaiting)).toBeUndefined();
	});

	it('is the address alone when the signed-in account does not sync', () => {
		const {owner, enabled} = setup({
			account: ALICE,
			connection: signedIn(ALICE, SECRET),
			enabled: false,
		});
		expect(get(owner)).toBe(ALICE);
		enabled.set(() => true);
		expect(get(owner)).toEqual({owner: ALICE, privateKey: SECRET});

		const noService = setup({
			account: ALICE,
			connection: signedIn(ALICE, SECRET),
			syncAvailable: false,
		});
		expect(get(noService.owner)).toBe(ALICE);
	});

	it('never pairs a secret with another account', () => {
		const {owner, awaiting} = setup({
			account: BOB,
			connection: signedIn(ALICE, SECRET),
		});
		expect(get(owner)).toBeUndefined();
		expect(get(awaiting)).toBe(BOB);
	});

	it('is nothing with no secret, or with no account', () => {
		const {owner, account, connection, awaiting} = setup({
			account: ALICE,
			connection: signedIn(ALICE),
		});
		expect(get(owner)).toBeUndefined();
		account.set(undefined);
		connection.set({step: 'Idle'});
		expect(get(owner)).toBeUndefined();
		expect(get(awaiting)).toBeUndefined();
	});
});

describe('createSyncPreference', () => {
	function memoryStorage() {
		const items = new Map<string, string>();
		return {
			getItem: (key: string) => items.get(key) ?? null,
			setItem: (key: string, value: string) => void items.set(key, value),
		};
	}

	it('syncs every account unless this device was told not to, and remembers it', () => {
		const storage = memoryStorage();
		const preference = createSyncPreference(storage);
		expect(get(preference.enabled)(ALICE)).toBe(true);
		preference.set(ALICE, false);
		expect(get(preference.enabled)(ALICE)).toBe(false);
		expect(get(preference.enabled)(BOB)).toBe(true);

		const again = createSyncPreference(storage);
		expect(get(again.enabled)(ALICE)).toBe(false);
		again.set(ALICE, true);
		expect(get(again.enabled)(ALICE)).toBe(true);
		expect(get(createSyncPreference(storage).enabled)(ALICE)).toBe(true);
	});

	it('works without storage (server, prerender)', () => {
		const preference = createSyncPreference(undefined);
		preference.set(ALICE, false);
		expect(get(preference.enabled)(ALICE)).toBe(false);
	});
});
