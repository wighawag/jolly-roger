import 'fake-indexeddb/auto';
import {afterEach, describe, expect, it} from 'vitest';
import {createWalletClient, custom, parseEther} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {createBrowserStateStore, createIndexerState} from '@etherfold/browser';
import {graphqlQueryHandler} from '@etherfold/graphql/worker';
import {
	declareEntities,
	fromEntityProcessor,
	openForWriting,
	type EntityProcessor,
} from '@etherfold/processor-entities';
import {startEmbeddedNode, type EmbeddedNode} from '#lib/embedded/node.js';
import {createIndexed, type IndexedValue} from '#lib/indexer/indexed.js';
import {
	StateQueryError,
	type StateFollowerSpec,
} from '#lib/indexer/follower.js';

// No `.svelte.` infix: the `server` project, in node, where webevm's core runs.
//
// THE CHAIN IN THE TAB WAKES ITS INDEXER: every block the embedded node mines is
// announced (`#lib/indexer/heads.js`), and the indexed store folding that chain
// wakes its host, which folds the block at once instead of after etherfold's
// four-second rest at the tip (3.2 to 4.0 s click to board in TCR's indexed
// build before this, EC0 of the embedded-chain plan on jolly-roger `work`).
// The host drives itself as a worker's does (`startAutoIndexing`, the default
// rest), and the test reads the progress it pushes.

const CHAIN_ID = 31337;
const KEY =
	'0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;
const ACCOUNT = privateKeyToAccount(KEY);
const RECIPIENT = '0x00000000000000000000000000000000000c0ffe' as const;

const entities = declareEntities([
	{name: 'ping', id: 'id', fields: {count: 'integer'}},
]);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const nothing: EntityProcessor<any> = {entities, async onPing() {}};
/** A real GraphQL read, at the tip, as the world's board is read: no ping is ever emitted, so it counts none. */
const follower: StateFollowerSpec<'ping', {pings: number}> = {
	parts: ['ping'],
	partOf: {ping: 'ping'},
	async read(execute) {
		const result = await execute({query: '{ ping(first: 10) { count } }'});
		if (result.errors?.length) {
			throw new StateQueryError(result.errors[0].message, undefined);
		}
		return {
			data: {pings: (result.data as {ping: unknown[]}).ping.length},
			block: result.extensions?.block ?? undefined,
			blockHash: result.extensions?.blockHash ?? undefined,
		};
	},
};
const source = {
	chainId: String(CHAIN_ID),
	contracts: [
		{
			abi: [
				{
					type: 'event',
					name: 'Ping',
					inputs: [{name: 'n', type: 'uint256', indexed: false}],
				},
			],
			address: RECIPIENT,
		},
	],
};

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	while (cleanups.length) await cleanups.pop()!();
});

async function sendOne(target: EmbeddedNode) {
	const wallet = createWalletClient({
		account: ACCOUNT,
		chain: {
			id: target.chainId,
			name: 'test',
			nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
			rpcUrls: {default: {http: []}},
		},
		transport: custom(target.provider as never),
	});
	await wallet.sendTransaction({to: RECIPIENT, value: 1n});
}

async function head(target: EmbeddedNode): Promise<number> {
	return Number(
		BigInt(
			(await target.provider.request({method: 'eth_blockNumber'})) as string,
		),
	);
}

describe('the embedded node and its indexer', () => {
	it('folds every block the node mines well inside the rest at the tip', async () => {
		const node = await startEmbeddedNode({
			chainId: CHAIN_ID,
			initialBalances: {[ACCOUNT.address]: parseEther('10')},
		});
		cleanups.push(() => node.dispose());
		await sendOne(node);

		const indexer = createIndexerState({
			createState: async (_context, {signal}) =>
				openForWriting(
					await createBrowserStateStore(entities, {
						databaseName: `node-wakes-${Date.now()}-${Math.random()}`,
					}),
					{signal},
				),
			createProcessor: (state) => fromEntityProcessor(nothing)(state),
		});
		await indexer.init({
			provider: node.provider as never,
			source: source as never,
			config: {stream: {finality: 12}},
		});
		cleanups.push(() => indexer.dispose?.());
		await indexer.startAutoIndexing();

		const indexed = createIndexed({
			provider: node.provider as never,
			worker: {kind: 'world', name: 'node-wakes-test', chainId: CHAIN_ID},
			host: () => indexer.mainThreadHost({query: graphqlQueryHandler()}),
			source,
			finality: 12,
			follower,
		});
		let value: IndexedValue<{pings: number}> = {};
		cleanups.push(indexed.subscribe((next) => (value = next)));

		async function folded(block: number, within: number): Promise<number> {
			const started = Date.now();
			while (Date.now() - started < within) {
				if ((value.progress?.lastToBlock ?? -1) >= block) {
					return Date.now() - started;
				}
				await new Promise((resolve) => setTimeout(resolve, 10));
			}
			throw new Error(`block ${block} was not folded within ${within} ms`);
		}

		await folded(await head(node), 5000);
		await indexed.refresh();
		expect(value.error).toBeUndefined();
		expect(value.read?.data).toEqual({pings: 0});
		// let the first cycle end, so the host is resting
		await new Promise((resolve) => setTimeout(resolve, 200));
		for (let i = 0; i < 3; i++) {
			await sendOne(node);
			expect(await folded(await head(node), 1500)).toBeLessThan(1500);
		}
		// and the store still answers its reads (no event was folded, so it names no block)
		await indexed.refresh();
		expect(value.error).toBeUndefined();
		expect(value.read?.data).toEqual({pings: 0});
	}, 60_000);
});
