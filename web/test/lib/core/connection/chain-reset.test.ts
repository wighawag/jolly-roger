import {describe, it, expect} from 'vitest';
import {get, writable} from 'svelte/store';
import {
	createChainResetStore,
	genesisStorageKey,
	type GenesisStorage,
} from '../../../../src/lib/core/connection/chain-reset';
import type {ConnectionStateSnapshot} from '../../../../src/lib/core/connection/connection-flow';

const OLD = '0x' + '1'.repeat(64);
const NEW = '0x' + '2'.repeat(64);

function memoryStorage(initial: Record<string, string> = {}): GenesisStorage & {
	data: Map<string, string>;
} {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => {
			data.set(key, value);
		},
	};
}

const metamask: ConnectionStateSnapshot = {
	step: 'WalletConnected',
	mechanism: {type: 'wallet', name: 'MetaMask'},
	wallet: {
		info: {uuid: 'u1', name: 'MetaMask', icon: '', rdns: 'io.metamask'},
	},
};
const burner: ConnectionStateSnapshot = {
	step: 'WalletConnected',
	mechanism: {type: 'wallet', name: 'Burner Wallet'},
	wallet: {
		info: {
			uuid: 'u2',
			name: 'Burner Wallet',
			icon: '',
			rdns: 'app.etherplay.burner-wallet',
			autoApproves: true,
		},
	},
};
const idle: ConnectionStateSnapshot = {step: 'Idle'};

function setup(params: {
	chainId?: number;
	genesisHash?: string;
	stored?: string;
	connection?: ConnectionStateSnapshot;
}) {
	const chainId = params.chainId ?? 31337;
	const storage = memoryStorage(
		params.stored ? {[genesisStorageKey(chainId)]: params.stored} : {},
	);
	const connection = writable<ConnectionStateSnapshot>(
		params.connection ?? metamask,
	);
	const store = createChainResetStore({
		storage,
		chain: {
			id: chainId,
			genesisHash: 'genesisHash' in params ? params.genesisHash : NEW,
		},
		connection,
	});
	return {storage, connection, store};
}

describe('createChainResetStore', () => {
	it('records a first visit silently', () => {
		const {storage, store} = setup({});
		expect(get(store).show).toBe(false);
		expect(storage.data.get(genesisStorageKey(31337))).toBe(NEW);
	});

	it('says nothing when the genesis is the one already seen', () => {
		const {store} = setup({stored: NEW});
		expect(get(store).show).toBe(false);
	});

	it('shows the reset to a wallet that prompts, naming the chain', () => {
		const {storage, store} = setup({stored: OLD});
		expect(get(store)).toEqual({show: true, chainId: 31337});
		// Not recorded until acknowledged, so a reload still shows it.
		expect(storage.data.get(genesisStorageKey(31337))).toBe(OLD);
	});

	it('never shows it for a wallet that auto-approves (the burner)', () => {
		const {store, connection} = setup({stored: OLD, connection: burner});
		expect(get(store).show).toBe(false);
		connection.set(metamask);
		expect(get(store).show).toBe(true);
	});

	it('does not show it while no wallet is chosen', () => {
		const {store} = setup({stored: OLD, connection: idle});
		expect(get(store).show).toBe(false);
	});

	it('does not show it on the wallet picker, before a wallet is named', () => {
		// WalletToChoose: the mechanism is a wallet with no name yet, which is
		// also where a failed connect rests; the user may yet pick the burner.
		const {store} = setup({
			stored: OLD,
			connection: {step: 'WalletToChoose', mechanism: {type: 'wallet'}},
		});
		expect(get(store).show).toBe(false);
	});

	it('does not show it for an account that is not a browser wallet', () => {
		// A hosted account (email, social) has no wallet-side nonce cache.
		const {store} = setup({
			stored: OLD,
			connection: {step: 'SignedIn', mechanism: {type: 'email'}},
		});
		expect(get(store).show).toBe(false);
	});

	it('acknowledging records the new genesis and hides it', () => {
		const {storage, store} = setup({stored: OLD});
		store.acknowledge();
		expect(get(store).show).toBe(false);
		expect(storage.data.get(genesisStorageKey(31337))).toBe(NEW);
	});

	it('applies to 1337 and to an id in the local dev range', () => {
		expect(get(setup({chainId: 1337, stored: OLD}).store).show).toBe(true);
		expect(get(setup({chainId: 313370000000001, stored: OLD}).store).show).toBe(
			true,
		);
	});

	it('is inert on a real network id, leaving the storage alone', () => {
		const {storage, store} = setup({chainId: 1, stored: OLD});
		expect(get(store).show).toBe(false);
		expect(storage.data.get(genesisStorageKey(1))).toBe(OLD);
	});

	it('is inert when the export carries no genesis hash', () => {
		const {storage, store} = setup({stored: OLD, genesisHash: undefined});
		expect(get(store).show).toBe(false);
		expect(storage.data.get(genesisStorageKey(31337))).toBe(OLD);
	});

	it('stays silent when the storage throws', () => {
		const storage: GenesisStorage = {
			getItem: () => {
				throw new Error('denied');
			},
			setItem: () => {
				throw new Error('denied');
			},
		};
		const store = createChainResetStore({
			storage,
			chain: {id: 31337, genesisHash: NEW},
			connection: writable(metamask),
		});
		expect(get(store).show).toBe(false);
		expect(() => store.acknowledge()).not.toThrow();
	});
});
