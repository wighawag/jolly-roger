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
		async load(key) {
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
			const data = await adapter.load(key);
			if (secret && data !== undefined) await adapter.save(key, data);
			return data;
		},
	};
}
