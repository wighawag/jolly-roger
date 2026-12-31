import {describe, expect, it, vi} from 'vitest';
import {readable} from 'svelte/store';

/**
 * The connection's clients, by what the chain declares: on one that makes blocks
 * on demand their reads carry the time, on any other they are what they were. What
 * reads the chain's blocks as they are (the indexer, the observer) takes the
 * connection's own provider, which is never wrapped.
 */
let exported: {chain: Record<string, unknown>} = {chain: {}};

vi.mock('#lib/deployments-store.js', () => ({
	deployments: {
		get: () => exported,
		subscribe: readable(exported).subscribe,
	},
}));

const {createPaymentRail, establishRemoteConnection} =
	await import('#lib/core/connection/remote.js');
const {chainClockOf} = await import('#lib/core/connection/chain-clock.js');

const TO = '0x0000000000000000000000000000000000000001';
const DATA = '0x12345678';

/** What the node says the time is, if it does. */
let nodeDate: string | undefined;

function chainWith(properties: Record<string, unknown>) {
	const asked: {method: string; params: unknown[]}[] = [];
	exported = {
		chain: {
			id: 7529638,
			name: 'a chain',
			nativeCurrency: {decimals: 18, name: 'Ether', symbol: 'ETH'},
			rpcUrls: {default: {http: ['http://node.invalid']}},
			properties,
		},
	};
	vi.stubGlobal('fetch', async (_: string, init: {body: string}) => {
		const {id, method, params} = JSON.parse(init.body);
		asked.push({method, params});
		const result =
			method === 'eth_getBlockByNumber'
				? {number: '0x5', timestamp: '0x5'}
				: '0x1';
		return new Response(JSON.stringify({jsonrpc: '2.0', id, result}), {
			headers: {
				'content-type': 'application/json',
				...(nodeDate ? {date: nodeDate} : {}),
			},
		});
	});
	const established = establishRemoteConnection({
		nodeURL: 'http://node.invalid',
		targetStep: 'WalletConnected',
		walletOnly: true,
	});
	return {asked, ...established};
}

describe('the clients of the connection', () => {
	it('read as of now on a chain that makes blocks on demand', async () => {
		const {asked, publicClient, connection, chainInfo} = chainWith({
			blocksOnDemand: true,
		});
		expect(chainClockOf(publicClient)).toBeDefined();
		await publicClient.call({to: TO, data: DATA});
		expect(asked.at(-1)).toEqual({
			method: 'eth_call',
			params: [
				{to: TO, data: DATA},
				'latest',
				{},
				{time: expect.stringMatching(/^0x[0-9a-f]+$/)},
			],
		});
		await createPaymentRail(chainInfo, {
			nodeURL: 'http://node.invalid',
		}).publicClient.call({to: TO, data: DATA});
		expect(asked.at(-1)!.params).toHaveLength(4);

		await connection.provider.request({
			method: 'eth_call',
			params: [{to: TO, data: DATA}, 'latest'],
		});
		expect(asked.at(-1)!.params).toEqual([{to: TO, data: DATA}, 'latest']);
	});

	it('go by the time the node says', async () => {
		nodeDate = 'Fri, 01 Jan 2100 00:00:00 GMT';
		const {publicClient} = chainWith({blocksOnDemand: true});
		await publicClient.call({to: TO, data: DATA});
		nodeDate = undefined;
		expect(chainClockOf(publicClient)!.now()).toBeGreaterThanOrEqual(
			Date.UTC(2100, 0) / 1000,
		);
	});

	it('ask what they always asked on any other', async () => {
		const {asked, publicClient, chainInfo} = chainWith({
			averageBlockTimeMs: 1000,
		});
		expect(chainClockOf(publicClient)).toBeUndefined();
		await publicClient.call({to: TO, data: DATA});
		await publicClient.estimateGas({to: TO, data: DATA});
		await createPaymentRail(chainInfo, {
			nodeURL: 'http://node.invalid',
		}).publicClient.call({to: TO, data: DATA});
		const call = {to: TO, data: DATA};
		expect(asked).toEqual([
			{method: 'eth_call', params: [call, 'latest']},
			{method: 'eth_estimateGas', params: [call]},
			{method: 'eth_call', params: [call, 'latest']},
		]);
	});

	it('ask for a receipt by the block time the chain declares', () => {
		const intervals = (properties: Record<string, unknown>) => {
			const {publicClient, chainInfo} = chainWith(properties);
			const rail = createPaymentRail(chainInfo, {
				nodeURL: 'http://node.invalid',
			});
			return [publicClient.pollingInterval, rail.publicClient.pollingInterval];
		};
		expect(intervals({averageBlockTimeMs: 1_000})).toEqual([500, 500]);
		expect(intervals({})).toEqual([4_000, 4_000]);
	});
});
