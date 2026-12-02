import {derived, writable, type Readable} from 'svelte/store';
import {
	walletAutoApproves,
	type ConnectionStateSnapshot,
} from './connection-flow';
import {isLocalDevChainId} from './dev-chain-id';

/**
 * A DEV CHAIN THAT WAS RESET UNDER THE SAME CHAIN ID, said before anything is
 * sent rather than explained after a transaction is stuck.
 *
 * Browser wallets (MetaMask, Rabby) cache nonces and activity per chain id and
 * do not notice that a local dev chain was reset: after a restart they sign
 * with nonces the new chain has not reached, and the transactions never mine
 * (finding F32, measured on both). `nonce-cache.ts` explains it once it has
 * happened; this says it up front, from a signal every reset leaves: the
 * chain's GENESIS HASH changes while its id does not.
 *
 * The genesis hash comes from the exported deployments (rocketh records it at
 * deploy time), so the check costs no RPC call. The last one seen is kept per
 * chain id in the browser's storage. A first visit records it silently (there
 * is nothing to compare with); a different one later means a reset since, and
 * the notice stays up, across reloads, until the user acknowledges it, which
 * records the new hash.
 *
 * WHO SEES IT, deliberately narrow:
 *
 * - Only on a local dev chain id (31337, 1337 or rocketh's fresh-id range, see
 *   `dev-chain-id.ts`). A public network never changes its genesis, and a
 *   production build pointed at a local chain (the e2e's, a LAN box's) is
 *   exactly where it can, which is why this is NOT gated on a dev build.
 * - Only while the connected wallet PROMPTS (`walletAutoApproves` is false).
 *   The burner wallet asks the node for every nonce, so a reset costs it
 *   nothing, and since every `pnpm start` is a reset, showing it to the burner
 *   would open every dev session on a notice about a problem it does not have.
 *   A wallet that is not known is assumed to prompt (the library's default).
 *
 * The decision is the spec's 7(a) (`work/specs/proposed/dev-chain-fresh-chain-id.md`
 * on the `work` branch): default-on, no wallet cost, and still the remedy for
 * whoever does not opt into a fresh chain id per start.
 */

/** The two calls this needs from `localStorage`, so a test can pass a Map. */
export type GenesisStorage = Pick<Storage, 'getItem' | 'setItem'>;

export type ChainResetValue = {
	/** Whether the notice should be on screen now. */
	show: boolean;
	/** The chain that was reset, while `show` is true. */
	chainId?: number;
};

export type ChainResetStore = Readable<ChainResetValue> & {
	/** The user has read it: record the new genesis and hide the notice. */
	acknowledge: () => void;
};

/** Where the last genesis hash seen for a chain id is kept. */
export function genesisStorageKey(chainId: number): string {
	return `__chain_genesis__${chainId}`;
}

function read(storage: GenesisStorage, key: string): string | null {
	try {
		return storage.getItem(key);
	} catch {
		return null;
	}
}

function write(storage: GenesisStorage, key: string, value: string): boolean {
	try {
		storage.setItem(key, value);
		return true;
	} catch {
		return false;
	}
}

/**
 * A browser wallet is in use (chosen, past the picker) and it prompts its
 * user. A hosted account (email, social) is not a wallet with a nonce cache of
 * its own, so it does not count. On the wallet picker (`WalletToChoose`, also
 * where a failed connect rests) no wallet is named yet, and the user may still
 * pick the burner, so nothing is said there either.
 */
function promptingWalletInUse(state: ConnectionStateSnapshot): boolean {
	if (
		state.step === undefined ||
		state.step === 'Idle' ||
		state.step === 'MechanismToChoose' ||
		state.step === 'WalletToChoose' ||
		state.mechanism?.type !== 'wallet' ||
		(state.mechanism.name === undefined && state.wallet === undefined)
	) {
		return false;
	}
	return !walletAutoApproves(state);
}

export function createChainResetStore(params: {
	storage: GenesisStorage;
	chain: {id: number; genesisHash?: string};
	connection: Readable<ConnectionStateSnapshot>;
}): ChainResetStore {
	const {storage, chain, connection} = params;
	const key = genesisStorageKey(chain.id);
	const genesisHash = chain.genesisHash;

	let reset = false;
	if (genesisHash && isLocalDevChainId(chain.id)) {
		const seen = read(storage, key);
		if (seen === null) {
			// First visit (or storage we cannot read): nothing to compare with.
			write(storage, key, genesisHash);
		} else if (seen !== genesisHash) {
			reset = true;
		}
	}

	const pending = writable(reset);

	const store = derived(
		[pending, connection],
		([$pending, $connection]): ChainResetValue =>
			$pending && promptingWalletInUse($connection)
				? {show: true, chainId: chain.id}
				: {show: false},
	);

	return {
		subscribe: store.subscribe,
		acknowledge() {
			if (genesisHash) write(storage, key, genesisHash);
			pending.set(false);
		},
	};
}

/** A store that never shows anything, for where there is no storage. */
export const inactiveChainResetStore: ChainResetStore = {
	subscribe: writable<ChainResetValue>({show: false}).subscribe,
	acknowledge: () => {},
};
