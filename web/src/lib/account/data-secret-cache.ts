import {get, type Readable} from 'svelte/store';
import {signedInDataSecret} from './sync';

/**
 * THE DATA SECRETS OF THE ACCOUNTS SIGNED IN DURING THIS TAB'S LIFE, IN MEMORY.
 *
 * An account's data is stored encrypted with its data secret (connect's
 * `account.dataSecret`, see ./local-storage), which the connection holds only
 * while it is signed in as that account. A transaction the account sent can be
 * answered by the wallet after the user cancelled the connection or switched
 * to another account, and it is filed into the data of the account that sent
 * it (`fileBroadcastFor` in ./AccountData). Without the secret that data
 * cannot be opened, and the transaction would only be kept by the in-flight
 * ledger, as a hash.
 *
 * WHERE THE SECRET LIVES, AND FOR HOW LONG. In this Map, in the page's memory,
 * and NOWHERE ELSE: it is never written to any storage, so it is gone when the
 * tab closes or reloads. It is added each time the connection is signed in as
 * an account, KEPT across a Cancel and an account switch (which is the point:
 * those are the moments a late transaction needs it), and removed for an
 * account when the user explicitly disconnects it ({@link withForgetOnDisconnect}):
 * the navbar's Disconnect, and the top-up's re-authorise, which signs the user
 * out before signing them in again and says so before they press it.
 * It holds nothing the page did not already hold: a secret enters it only from
 * the connection, while signed in.
 *
 * NOT THE SAME THING AS CONNECT'S MEMORY. Switching back to an account signed
 * in earlier in this tab needs no signature: connect remembers wallet sign-ins
 * itself (`rememberSignedInAccounts`, core/connection/remote) and restores
 * them. This cache answers another question: opening the data of an account
 * the connection is NOT signed in as right now, to file a transaction it sent.
 * It also keeps hosted sign-ins (email, social), which connect does not
 * remember.
 */
export type DataSecretCache = {
	/** The secret of `account` if it was signed in during this tab's life. */
	get(account: `0x${string}`): `0x${string}` | undefined;
	/** Forget the secret of `account` (an explicit disconnect). */
	forget(account: `0x${string}`): void;
	/** Stop following the connection (tests; the app's lives as long as the page). */
	stop(): void;
};

export function createDataSecretCache(
	connection: Readable<unknown>,
): DataSecretCache {
	const secrets = new Map<string, `0x${string}`>();
	const stop = connection.subscribe((state) => {
		const address = signedInAddress(state);
		if (!address) return;
		const secret = signedInDataSecret(state, address);
		if (secret) secrets.set(address.toLowerCase(), secret);
	});
	return {
		get: (account) => secrets.get(account.toLowerCase()),
		forget: (account) => {
			secrets.delete(account.toLowerCase());
		},
		stop,
	};
}

/**
 * The data secret of `account`: the connection's while it is signed in as it,
 * else one kept from earlier in this tab's life. Both, because the connection
 * can already show a sign-in before the cache's own subscriber has run.
 */
export function dataSecretOf(
	connection: Readable<unknown>,
	cache: DataSecretCache,
	account: `0x${string}`,
): `0x${string}` | undefined {
	return signedInDataSecret(get(connection), account) ?? cache.get(account);
}

/** The address the connection is signed in as, read structurally. */
function signedInAddress(state: unknown): `0x${string}` | undefined {
	const value = state as
		{step?: string; account?: {address?: `0x${string}`}} | undefined;
	return value?.step === 'SignedIn' ? value.account?.address : undefined;
}

/** The account the connection is about, signed in or not, read structurally. */
function connectedAddress(state: unknown): `0x${string}` | undefined {
	const value = state as
		| {
				account?: {address?: `0x${string}`};
				mechanism?: {address?: `0x${string}`};
		  }
		| undefined;
	return value?.account?.address ?? value?.mechanism?.address;
}

/**
 * The connection, with `disconnect()` forgetting the secret of the account it
 * disconnects: an explicit disconnect is the user saying they are done with
 * that account on this page, so the page lets go of what opens its data. A
 * Cancel, an account switch or a sign-in as another account forget nothing.
 */
export function withForgetOnDisconnect<
	C extends Readable<unknown> & {disconnect: () => void},
>(connection: C, cache: DataSecretCache): C {
	return {
		...connection,
		disconnect() {
			const address = connectedAddress(get(connection));
			if (address) cache.forget(address);
			connection.disconnect();
		},
	};
}
