import {describe, it, expect, vi} from 'vitest';
import {writable} from 'svelte/store';
import {
	createAccountData,
	readAllStoredOperations,
	type OnchainOperation,
	type TransactionMetadata,
} from '../../../src/lib/account/AccountData';
import type {TypedDeployments} from '../../../src/lib/core/connection/types';

/**
 * A TRANSACTION BELONGS TO THE ACCOUNT THAT SENT IT, whichever is connected
 * when the wallet finally sends it.
 *
 * The wallet may answer long after the user moved on: they cancelled the
 * connection while it held the transaction, switched account, or reloaded.
 * The broadcast was filed only into the CONNECTED account's data, so in those
 * cases it went to the in-flight ledger (hash kept, nothing tracked) or into
 * the WRONG account's list. `fileBroadcastFor` opens the sender's own data for
 * the occasion. Browser project for a real localStorage, which is what the
 * sender's data is read back from.
 */

const SENDER = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266' as const;
const OTHER = '0x70997970c51812dc3b0a44f9e2b6b8ff5f3b9e8f' as const;
const SCOPE = '0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0' as const;

const deployments = {
	chain: {id: 31337, genesisHash: '0xgenesis'},
} as unknown as TypedDeployments;

function broadcast(nonce: number, from: `0x${string}` = SENDER) {
	return {
		hash: `0x${nonce.toString(16).padStart(64, '0')}` as `0x${string}`,
		from,
		nonce,
		broadcastTimestampMs: 1000,
		metadata: {
			type: 'functionCall',
			functionName: 'setMessage',
			args: [],
		} as unknown as TransactionMetadata,
	} as never;
}

/**
 * The operations stored in the clear for one account: this branch reads every
 * account's lists at once (`readAllStoredOperations`), so they are told apart
 * by their call's `from`.
 */
function storedFor(
	of: `0x${string}`,
): Record<string, OnchainOperation> | undefined {
	const all = readAllStoredOperations({deployments, scopeAddress: SCOPE});
	const mine = Object.fromEntries(
		all.operations
			.flatMap((list) => Object.entries(list))
			.filter(([, op]) => op.call.from.toLowerCase() === of.toLowerCase()),
	);
	return Object.keys(mine).length > 0 ? mine : undefined;
}

function setup(connected: `0x${string}` | undefined) {
	localStorage.clear();
	const account = writable<`0x${string}` | undefined>(connected);
	const accountData = createAccountData({
		accountStore: account,
		deployments,
		clock: {now: () => 1000} as never,
		scopeAddress: SCOPE,
	});
	const stop = accountData.subscribe(() => {});
	const stored = storedFor;
	return {account, accountData, stop, stored};
}

describe("fileBroadcastFor: into the sender's data", () => {
	it('files it when no account is connected (a Cancel while the wallet held it)', async () => {
		const {accountData, stop, stored} = setup(undefined);
		try {
			expect(accountData.canWriteFor(SENDER)).toBe(false);
			await accountData.fileBroadcastFor(broadcast(7), undefined);
			const operations = Object.values(stored(SENDER) ?? {});
			expect(operations).toHaveLength(1);
			expect(operations[0].attempts[0].nonce).toBe(7);
		} finally {
			stop();
		}
	});

	it("files it into the sender's data, not the connected account's", async () => {
		const {accountData, stop, stored} = setup(OTHER);
		try {
			await vi.waitFor(() => expect(accountData.isReady()).toBe(true));
			expect(accountData.canWriteFor(OTHER)).toBe(true);
			expect(accountData.canWriteFor(SENDER)).toBe(false);

			await accountData.fileBroadcastFor(broadcast(8), undefined);
			expect(
				Object.keys(
					readAllStoredOperations({
						deployments,
						scopeAddress: SCOPE,
					}).operations.find((list) =>
						Object.values(list).some(
							(op) => op.call.from.toLowerCase() === SENDER,
						),
					) ?? {},
				),
			).toHaveLength(1);
			// The connected account's list is untouched.
			expect(Object.values(accountData.read()?.operations ?? {})).toHaveLength(
				0,
			);
		} finally {
			stop();
		}
	});

	it('is there when the sender connects again', async () => {
		const {account, accountData, stop} = setup(undefined);
		try {
			await accountData.fileBroadcastFor(broadcast(9), undefined);
			account.set(SENDER);
			await vi.waitFor(() => expect(accountData.isReady()).toBe(true));
			const operations = Object.values(accountData.read()?.operations ?? {});
			expect(operations).toHaveLength(1);
			expect(operations[0].call.from.toLowerCase()).toBe(SENDER);
		} finally {
			stop();
		}
	});

	it("waits for the sender's data when it is the one still loading", async () => {
		const {accountData, stop} = setup(SENDER);
		try {
			// Before the store has answered: not writable on this call stack, but
			// filed into the live store once it has loaded.
			await accountData.fileBroadcastFor(broadcast(10), undefined);
			const operations = Object.values(accountData.read()?.operations ?? {});
			expect(operations).toHaveLength(1);
		} finally {
			stop();
		}
	});

	it("still files it when the account switches while the sender's data loads", async () => {
		const {account, accountData, stop, stored} = setup(SENDER);
		try {
			const filing = accountData.fileBroadcastFor(broadcast(13), undefined);
			account.set(OTHER);
			await filing;
			await vi.waitFor(() =>
				expect(Object.values(stored(SENDER) ?? {})).toHaveLength(1),
			);
		} finally {
			stop();
		}
	});

	it('keeps both of two transactions filed together', async () => {
		// A Cancel with two transactions in the wallet: both answered at once,
		// each filed into the same account's data, neither save dropping the other.
		const {accountData, stop, stored} = setup(undefined);
		try {
			await Promise.all([
				accountData.fileBroadcastFor(broadcast(30), undefined),
				accountData.fileBroadcastFor(broadcast(31), undefined),
			]);
			const nonces = Object.values(stored(SENDER) ?? {})
				.map((op) => op.attempts[0].nonce)
				.sort();
			expect(nonces).toEqual([30, 31]);
		} finally {
			stop();
		}
	});

	it('updates the final values of a transaction filed there', async () => {
		const {accountData, stop, stored} = setup(undefined);
		try {
			const sent = broadcast(11) as {hash: `0x${string}`};
			await accountData.fileBroadcastFor(sent as never, undefined);
			await accountData.updateKnownFor({
				...(sent as object),
				from: SENDER,
				nonce: 11,
				to: OTHER,
				known: true,
			} as never);
			const operations = Object.values(stored(SENDER) ?? {});
			expect(operations[0].call.to).toBe(OTHER);
		} finally {
			stop();
		}
	});

	it('rejects, so the ledger keeps the hash, when the data cannot be opened', async () => {
		localStorage.clear();
		const accountData = createAccountData({
			accountStore: writable<`0x${string}` | undefined>(undefined),
			deployments,
			clock: {now: () => 1000} as never,
			scopeAddress: SCOPE,
			// An account whose data is encrypted with a key this session lacks.
			detachedOwner: () => undefined,
		});
		const stop = accountData.subscribe(() => {});
		try {
			await expect(
				accountData.fileBroadcastFor(broadcast(12), undefined),
			).rejects.toThrow(/cannot be opened/);
		} finally {
			stop();
		}
	});
});

describe('fileBroadcastFor: a sender whose data is stored encrypted', () => {
	// Signed-in data is stored encrypted with the account's data secret
	// (./local-storage). Without the secret in this session, the record does not
	// load, so nothing is written over it: the filing fails and the ledger keeps
	// the hash. With it, the record is opened, written and stored encrypted again.
	const SECRET = `0x${'11'.repeat(32)}` as const;

	async function encryptedRecord() {
		localStorage.clear();
		const signedIn = createAccountData({
			accountStore: writable<`0x${string}` | undefined>(SENDER),
			deployments,
			clock: {now: () => 1000} as never,
			scopeAddress: SCOPE,
			dataSecretOf: () => SECRET,
		});
		const stop = signedIn.subscribe(() => {});
		await vi.waitFor(() => expect(signedIn.isReady()).toBe(true));
		await signedIn.fileBroadcastFor(broadcast(20), undefined);
		stop();
		const keys = Object.keys(localStorage);
		expect(keys).toHaveLength(1);
		return keys[0];
	}

	it('fails without the secret, leaving the record as it was', async () => {
		const key = await encryptedRecord();
		const before = localStorage.getItem(key);
		const accountData = createAccountData({
			accountStore: writable<`0x${string}` | undefined>(undefined),
			deployments,
			clock: {now: () => 1000} as never,
			scopeAddress: SCOPE,
			dataSecretOf: () => undefined,
		});
		const stop = accountData.subscribe(() => {});
		try {
			await expect(
				accountData.fileBroadcastFor(broadcast(21), undefined),
			).rejects.toThrow(/encrypted|sign in/);
			expect(localStorage.getItem(key)).toBe(before);
		} finally {
			stop();
		}
	});

	it('files it with the secret, still encrypted', async () => {
		const key = await encryptedRecord();
		const accountData = createAccountData({
			accountStore: writable<`0x${string}` | undefined>(undefined),
			deployments,
			clock: {now: () => 1000} as never,
			scopeAddress: SCOPE,
			dataSecretOf: () => SECRET,
		});
		const stop = accountData.subscribe(() => {});
		try {
			await accountData.fileBroadcastFor(broadcast(22), undefined);
			expect(localStorage.getItem(key)).not.toBe(null);
			// Both operations are there, read back with the secret.
			const reader = createAccountData({
				accountStore: writable<`0x${string}` | undefined>(SENDER),
				deployments,
				clock: {now: () => 1000} as never,
				scopeAddress: SCOPE,
				dataSecretOf: () => SECRET,
			});
			const stopReader = reader.subscribe(() => {});
			try {
				await vi.waitFor(() => expect(reader.isReady()).toBe(true));
				const nonces = Object.values(reader.read()?.operations ?? {})
					.map((op) => op.attempts[0].nonce)
					.sort();
				expect(nonces).toEqual([20, 22]);
			} finally {
				stopReader();
			}
			expect(
				readAllStoredOperations({deployments, scopeAddress: SCOPE}).encrypted,
			).toHaveLength(1);
		} finally {
			stop();
		}
	});
});
