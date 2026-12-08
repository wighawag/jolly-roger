import {
	createAesGcmProvider,
	createLocalStorageAdapter,
	isEncrypted,
	wrapWithEncryption,
	type Serializer,
	type WatchableStorage,
} from 'synqable';

/**
 * THE ACCOUNT DATA'S LOCAL STORAGE, encrypted when the account is signed in.
 *
 * With the account's data secret (connect's `account.dataSecret`), a record is
 * stored encrypted (AES-GCM) under a key derived from it under the label
 * below, a label of this use alone, so the key gives no other key derived from
 * the same secret (the sync service's, for one). A record still in the clear is
 * read, then saved again encrypted at once.
 *
 * Without the secret, a record is stored in the clear, as on a branch with no
 * sign-in. One that is encrypted is LOCKED: the load fails with
 * {@link AccountDataLockedError} rather than reading as nothing, because an
 * account that read as empty would be saved over its data at the next write.
 *
 * WHY IT IS WORTH IT: with "do not ask again" off (core/connection/
 * sign-in-choice), connect keeps nothing on the device, so nothing on it reads
 * the account's data until the user signs in again. With it on, the secret is
 * kept beside the data and the encryption protects nothing, which is harmless,
 * and spares a second format that would flip with the choice.
 */
export const LOCAL_STORAGE_KEY_LABEL = 'account data: local storage, v1';

/** An encrypted record, read without the secret: sign in to read it. */
export class AccountDataLockedError extends Error {
	constructor() {
		super('the account data is encrypted: sign in to read it');
		this.name = 'AccountDataLockedError';
	}
}

/** A record the signed-in account's secret does not decrypt: a real fault. */
export class AccountDataUnreadableError extends Error {
	constructor(cause: unknown) {
		super('the account data cannot be decrypted with this account', {cause});
		this.name = 'AccountDataUnreadableError';
	}
}

/**
 * Saves still being written, by key, across every adapter of this page.
 *
 * An encrypted save is asynchronous (AES-GCM), so its `setItem` lands after the
 * call returns. When the store of an account is rebuilt (sync switched on or
 * off), the old store's last save is started by its `stop()` and the new
 * store's load runs at once: reading before that save lands would load stale
 * data, and the new store's next save would then overwrite the old one's. So a
 * load waits for the saves of its key that are in flight.
 */
const savesInFlight = new Map<string, Set<Promise<unknown>>>();

function track(key: string, saving: Promise<unknown>): void {
	const pending = savesInFlight.get(key) ?? new Set();
	savesInFlight.set(key, pending);
	pending.add(saving);
	void saving
		.catch(() => {})
		.finally(() => {
			pending.delete(saving);
			if (pending.size === 0) savesInFlight.delete(key);
		});
}

async function savesDone(key: string): Promise<void> {
	let pending = savesInFlight.get(key);
	while (pending && pending.size > 0) {
		await Promise.allSettled([...pending]);
		pending = savesInFlight.get(key);
	}
}

export function createAccountDataStorage<T>(params: {
	serializer: Serializer<T>;
	/** The account's data secret, when it is signed in. */
	secret?: `0x${string}`;
}): WatchableStorage<T> {
	const {secret} = params;
	const serializer = secret
		? wrapWithEncryption(
				params.serializer,
				createAesGcmProvider(secret, {info: LOCAL_STORAGE_KEY_LABEL}),
			)
		: params.serializer;
	// synqable's adapter for everything but the load: it reports a record it
	// cannot read as nothing, which is the one answer the load must not give.
	const adapter = createLocalStorageAdapter<T>(serializer);

	return {
		...adapter,
		save(key, data) {
			const saving = adapter.save(key, data);
			track(key, saving);
			return saving;
		},
		async load(key) {
			await savesDone(key);
			const raw = localStorage.getItem(key);
			if (!raw) return undefined;
			if (isEncrypted(raw)) {
				if (!secret) throw new AccountDataLockedError();
				try {
					return await serializer.deserialize(raw);
				} catch (error) {
					throw new AccountDataUnreadableError(error);
				}
			}
			// In the clear: as synqable reads it (a record it cannot parse is
			// nothing, as it always was), and encrypted at once when it can be.
			// A save that fails (a full storage) leaves it readable: the next
			// write tries again.
			const data = await adapter.load(key);
			if (secret && data !== undefined) {
				try {
					const saving = adapter.save(key, data);
					track(key, saving);
					await saving;
				} catch {
					// Kept in the clear for now.
				}
			}
			return data;
		},
	};
}
