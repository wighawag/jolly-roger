import {derived, writable, type Readable} from 'svelte/store';
import type {
	AccountWithSigner,
	Schema,
	SyncAdapterFactory,
	SyncOptions,
} from 'synqable';

/**
 * THE SEAM FOR SYNCING THE ACCOUNT DATA ACROSS DEVICES.
 *
 * This branch has no sync service and adds none: it is what one plugs into.
 * A branch that brings a service (`with/sync` brings waxdb) hands an
 * {@link AccountDataSync} to `createCoreContext` (its `accountDataSync`, from
 * the composition root, `context/index.ts`), and the account data then syncs
 * every signed-in account through it. Without one, nothing here runs and the
 * account data is what it always was: local storage, keyed by the address.
 *
 * THE ROOT IS connect's `account.dataSecret`: 32 secret bytes derived from the
 * origin entropy for the account's data, the same on every device and on both
 * sign-in paths, and present only once signed in. It is handed to synqable as
 * the store's `privateKey`, and the service derives its own keys from it. NEVER
 * `signer.privateKey` (its public key is public) and never a key-set key (they
 * sign and decrypt for other services).
 *
 * LOCAL STORAGE STAYS IN THE CLEAR, even with a secret: the storage adapter is
 * handed the key and ignores it. connect keeps the signed-in account, secret
 * included, in the same local storage, so a key derived from it would protect
 * nothing, and the in-flight ledger reads stored operations without the account
 * (`readStoredOperations`).
 */

/**
 * The deployment an account's data belongs to: the same scope as its local
 * storage key, so a reset dev chain or another deployment starts afresh.
 */
export type AccountDataScope = {
	chainId: number;
	genesisHash: string | undefined;
	scopeAddress: `0x${string}`;
};

/** A sync service for the account data, as the composition root hands it. */
export type AccountDataSync = {
	/**
	 * The synqable sync adapter factory for the data of one deployment. It is
	 * handed the account's data secret, and only ever a signed-in account's.
	 */
	adapterFactory<S extends Schema>(
		scope: AccountDataScope,
	): SyncAdapterFactory<S>;
	/** synqable's sync options; {@link DEFAULT_SYNC_OPTIONS} when omitted. */
	options?: SyncOptions;
};

/**
 * A push every two seconds at most: a waxdb deployment takes one write per
 * second per record, and synqable's default (1000) meets that limit often.
 */
export const DEFAULT_SYNC_OPTIONS: SyncOptions = {debounceMs: 2000};

/** Whether this device syncs an account's data, as one predicate. */
export type SyncEnabled = Readable<(account: `0x${string}`) => boolean>;

/**
 * What the account data is keyed by: the account and its data secret when it
 * is signed in AND this device syncs it, the address alone otherwise, nothing
 * with no account. synqable rebuilds the account's store when this changes (a
 * sign-in, a sync switched on or off), from local storage.
 *
 * `connection` is read structurally (`step`, `account.address`,
 * `account.dataSecret`), so a world's connection fits as well as the app's.
 */
export function accountDataOwner(params: {
	account: Readable<`0x${string}` | undefined>;
	connection: Readable<unknown>;
	enabled: SyncEnabled;
}): Readable<AccountDataOwner> {
	return derived(
		[params.account, params.connection, params.enabled],
		([$account, $connection, $enabled]) => {
			if (!$account) return undefined;
			const secret = dataSecretOf($connection, $account);
			if (!secret || !$enabled($account)) return $account;
			return {owner: $account, privateKey: secret};
		},
	);
}

/** Who the account data is of: see {@link accountDataOwner}. */
export type AccountDataOwner = `0x${string}` | AccountWithSigner | undefined;

function dataSecretOf(
	connection: unknown,
	account: `0x${string}`,
): `0x${string}` | undefined {
	const state = connection as
		| {
				step?: string;
				account?: {address?: string; dataSecret?: `0x${string}`};
		  }
		| undefined;
	if (state?.step !== 'SignedIn') return undefined;
	if (state.account?.address?.toLowerCase() !== account.toLowerCase()) {
		return undefined;
	}
	const secret = state.account.dataSecret;
	return typeof secret === 'string' && /^0x[0-9a-fA-F]{64}$/.test(secret)
		? secret
		: undefined;
}

const PREFERENCE_KEY = '__account_data_sync_off__';

/**
 * The user's choice, per account and per device: sync is on unless they turned
 * it off here. Kept in local storage (a list of the accounts it is off for);
 * in memory where there is none (the server, a prerender).
 */
export function createSyncPreference(
	storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
): {enabled: SyncEnabled; set(account: `0x${string}`, on: boolean): void} {
	const off = writable<ReadonlySet<string>>(read(storage));
	return {
		enabled: derived(
			off,
			($off) => (account: `0x${string}`) => !$off.has(account.toLowerCase()),
		),
		set(account, on) {
			off.update((current) => {
				const next = new Set(current);
				if (on) next.delete(account.toLowerCase());
				else next.add(account.toLowerCase());
				try {
					storage?.setItem(PREFERENCE_KEY, JSON.stringify([...next]));
				} catch {
					// A storage that refuses writes: the choice holds for this visit.
				}
				return next;
			});
		},
	};
}

function read(
	storage: Pick<Storage, 'getItem'> | undefined,
): ReadonlySet<string> {
	try {
		const parsed: unknown = JSON.parse(
			storage?.getItem(PREFERENCE_KEY) ?? '[]',
		);
		return new Set(
			Array.isArray(parsed)
				? parsed.filter((a): a is string => typeof a === 'string')
				: [],
		);
	} catch {
		return new Set();
	}
}
