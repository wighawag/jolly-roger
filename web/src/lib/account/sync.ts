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
 * every signed-in account through it. Without one, nothing syncs: the account
 * data stays on the device, keyed as below.
 *
 * THE ROOT IS connect's `account.dataSecret`: 32 secret bytes derived from the
 * origin entropy for the account's data, the same on every device and on both
 * sign-in paths, and present only once signed in. It is handed to synqable as
 * the store's `privateKey`, and the service derives its own keys from it. NEVER
 * `signer.privateKey` (its public key is public) and never a key-set key (they
 * sign and decrypt for other services).
 *
 * THE ACCOUNT DATA IS A SIGNED-IN ACCOUNT'S, where the app signs in
 * (`requireSignIn`): before sign-in there is no store at all, and the account
 * data says it is waiting for the sign-in ({@link awaitingSignIn}). It is stored
 * encrypted with a key derived from the same secret (./local-storage), whether
 * or not it syncs, so the device cannot read it without signing in when the
 * user chose not to be kept signed in (core/connection/sign-in-choice).
 *
 * THE PAGE KEEPS THE SECRETS IT SAW, in memory and never in storage, until the
 * tab closes or the user disconnects that account (./data-secret-cache): a
 * transaction an account sent is filed into its data when the wallet answers
 * after a Cancel or a switch, which needs the secret once the connection no
 * longer holds it.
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
	/** synqable's sync options, over {@link DEFAULT_SYNC_OPTIONS}. */
	options?: SyncOptions;
};

/**
 * What a service's own options are laid over, one by one.
 *
 * `debounceMs`: a push every two seconds at most. A waxdb deployment takes one
 * write per second per record, and synqable's default (1000) meets that limit
 * often.
 *
 * `askBeforeLeaving`: leaving with a change only not SENT yet asks nothing. It
 * is on this device's storage and is sent at the next load, so leaving delays it
 * for the other devices and loses nothing. A change not on storage yet still
 * asks, whatever this says, and so does a transaction being sent
 * (core/navigation).
 */
export const DEFAULT_SYNC_OPTIONS: SyncOptions = {
	debounceMs: 2000,
	askBeforeLeaving: false,
};

/** Whether this device syncs an account's data, as one predicate. */
export type SyncEnabled = Readable<(account: `0x${string}`) => boolean>;

/**
 * What the account data is keyed by: the account and its data secret when it
 * is signed in AND syncs (a service, and the user did not turn it off on this
 * device), the address alone otherwise, nothing with no account, and nothing
 * either before sign-in where the app signs in (`requireSignIn`). synqable
 * rebuilds the account's store when this changes (a sign-in, a sync switched
 * on or off), from local storage.
 *
 * `connection` is read structurally (`step`, `account.address`,
 * `account.dataSecret`), so a world's connection fits as well as the app's.
 */
export function accountDataOwner(params: {
	account: Readable<`0x${string}` | undefined>;
	connection: Readable<unknown>;
	enabled: SyncEnabled;
	/** Whether a sync service was handed in. */
	syncAvailable: boolean;
	/** Whether the account data waits for the sign-in (target `SignedIn`). */
	requireSignIn: boolean;
}): Readable<AccountDataOwner> {
	return derived(
		[params.account, params.connection, params.enabled],
		([$account, $connection, $enabled]) => {
			if (!$account) return undefined;
			const secret = signedInDataSecret($connection, $account);
			if (!secret) return params.requireSignIn ? undefined : $account;
			if (!params.syncAvailable || !$enabled($account)) return $account;
			return {owner: $account, privateKey: secret};
		},
	);
}

/**
 * The account whose data waits for its sign-in: known by its address (the
 * wallet connected, a signature asked, a stored session restoring) but not
 * signed in, where the app signs in. `undefined` otherwise. The account data
 * reports it as `loading` with `awaiting: 'sign-in'`, and the in-flight ledger
 * leaves its records for after the sign-in.
 */
export function awaitingSignIn(params: {
	account: Readable<`0x${string}` | undefined>;
	connection: Readable<unknown>;
	requireSignIn: boolean;
}): Readable<`0x${string}` | undefined> {
	return derived(
		[params.account, params.connection],
		([$account, $connection]) =>
			params.requireSignIn &&
			$account &&
			!signedInDataSecret($connection, $account)
				? $account
				: undefined,
	);
}

/** Who the account data is of: see {@link accountDataOwner}. */
export type AccountDataOwner = `0x${string}` | AccountWithSigner | undefined;

/**
 * The data secret of `account` when the connection is signed in as it, read
 * structurally; `undefined` otherwise.
 */
export function signedInDataSecret(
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
