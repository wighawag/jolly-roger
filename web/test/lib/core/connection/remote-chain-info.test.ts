import {describe, it, expect, vi, beforeEach} from 'vitest';
import {readable} from 'svelte/store';

/**
 * `establishRemoteConnection` REPLACES the exported RPC URL with
 * PUBLIC_CHAIN_INFO_NODE_URL when one is set (the dev stack's `//:8545`), which
 * would drop the `?chainId=<id>` rocketh-export puts on a fresh id's URL. So the
 * override applies the same rule, from the exported chain's id: MetaMask
 * refuses a second network on an RPC URL another network already uses (F32,
 * measured), and every fresh id needs its own.
 */

let exported: {chain: Record<string, unknown>} = {chain: {}};

vi.mock('#lib/deployments-store.js', () => ({
	deployments: {
		get: () => exported,
		subscribe: readable(exported).subscribe,
	},
}));

const {establishRemoteConnection} =
	await import('../../../../src/lib/core/connection/remote');

function chainWithId(id: number, http: string[]) {
	return {
		id,
		name: 'localhost',
		nativeCurrency: {decimals: 18, name: 'Ether', symbol: 'ETH'},
		rpcUrls: {default: {http}},
		genesisHash: '0x' + '1'.repeat(64),
		properties: {},
	};
}

const connect = (chainInfoNodeURL?: string) =>
	establishRemoteConnection({
		chainInfoNodeURL,
		targetStep: 'WalletConnected',
		walletOnly: true,
	});

describe('the chain info handed to the wallet', () => {
	beforeEach(() => {
		exported = {chain: {}};
	});

	it('carries the per-id URL for a fresh id when PUBLIC_CHAIN_INFO_NODE_URL is set', () => {
		exported = {
			chain: chainWithId(313370000000001, [
				'http://127.0.0.1:8545/?chainId=313370000000001',
			]),
		};
		const {chainInfo} = connect('http://127.0.0.1:8545');
		expect(chainInfo.rpcUrls.default.http).toEqual([
			'http://127.0.0.1:8545/?chainId=313370000000001',
		]);
	});

	it("keeps today's URL for a 31337 export", () => {
		exported = {chain: chainWithId(31337, ['http://127.0.0.1:8545'])};
		const {chainInfo} = connect('http://127.0.0.1:8545');
		expect(chainInfo.rpcUrls.default.http).toEqual(['http://127.0.0.1:8545']);
	});

	it('uses the export as it is when no override is set', () => {
		exported = {
			chain: chainWithId(313370000000001, [
				'http://127.0.0.1:8545/?chainId=313370000000001',
			]),
		};
		const {chainInfo} = connect(undefined);
		expect(chainInfo.rpcUrls.default.http).toEqual([
			'http://127.0.0.1:8545/?chainId=313370000000001',
		]);
	});
});
