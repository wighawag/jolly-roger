import 'fake-indexeddb/auto';
import {describe, expect, it, vi} from 'vitest';
import {
	declareEntities,
	fromEntityProcessor,
	type EntityProcessor,
} from '@etherfold/processor-entities';
import {deployInProcess} from 'jolly-roger-contracts/utils/in-process-chain.js';
import {appRoot} from '#lib/indexer/host.js';

describe("a worker's app root", () => {
	it('is where a built worker lives, under any path', () => {
		expect(
			appRoot('https://gw.example/ipfs/Qm/_app/immutable/workers/x-abc.js'),
		).toBe('https://gw.example/ipfs/Qm/');
		expect(appRoot('http://localhost:4173/_app/immutable/workers/x.js')).toBe(
			'http://localhost:4173/',
		);
	});

	it('is where Vite serves a worker from in development', () => {
		expect(
			appRoot('http://localhost:5173/src/lib/myapp/indexer.worker.ts?worker'),
		).toBe('http://localhost:5173/');
	});

	it('is refused for a URL it cannot read', () => {
		expect(() => appRoot('http://localhost:5173/worker.js')).toThrow(
			/cannot tell where the app is served from/,
		);
	});
});

describe("an offline world's indexer host", () => {
	/**
	 * The spec `hostWorldIndexer` hands etherfold's worker host, captured, and run
	 * here on this thread over hardhat's chain: the world's store must answer the
	 * GraphQL a follower asks, a read pinned to a block hash included (a store
	 * that lacks etherfold's query reads answers every query `internal-error`).
	 */
	it('answers a GraphQL read pinned to the hash of a block it folded', async () => {
		vi.resetModules();
		const hosted: Record<string, unknown>[] = [];
		vi.doMock('@etherfold/browser', async (original) => ({
			...(await original<typeof import('@etherfold/browser')>()),
			hostIndexerInThisWorker: (spec: Record<string, unknown>) => {
				hosted.push(spec);
			},
		}));
		vi.stubGlobal('self', {name: `myapp-world-${Date.now()}`});
		const chain = await deployInProcess();
		try {
			const {hostWorldIndexer} = await import('#lib/indexer/host.js');
			const {createIndexerState} = await import('@etherfold/browser');
			const {graphqlQueryHandler} = await import('@etherfold/graphql/worker');
			const {connectToIndexerHost} = await import('@etherfold/browser');
			const {workerExecutor} = await import('@etherfold/graphql/worker');
			const entities = declareEntities([
				{name: 'total', id: 'id', fields: {greetings: 'integer'}},
			]);
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			const counting: EntityProcessor<any> = {
				entities,
				async onMessageChanged(state) {
					const row = (await state.get('total', {id: 'all'})) as
						{greetings: number} | undefined;
					state.set(
						'total',
						{id: 'all'},
						{greetings: (row?.greetings ?? 0) + 1},
					);
				},
			};
			hostWorldIndexer({processor: counting});
			expect(hosted).toHaveLength(1);
			// its store is what is under test: the fold is the toy's, as in `indexed.test.ts`
			const spec = hosted[0] as {
				createState: Parameters<typeof createIndexerState>[0]['createState'];
			};

			const registry = chain.env.get('GreetingsRegistry');
			const [first] = chain.env.unnamedAccounts;
			for (const message of ['one', 'two']) {
				await chain.env.execute(
					registry as never,
					{
						functionName: 'setMessage',
						args: [message],
						account: first,
					} as never,
				);
			}
			const indexer = createIndexerState({
				createState: spec.createState,
				createProcessor: (state) => fromEntityProcessor(counting)(state),
			});
			await indexer.init({
				provider: chain.provider as never,
				source: {
					chainId: '31337',
					contracts: [
						{
							abi: registry.abi.filter(
								(entry: {type: string; name?: string}) =>
									entry.type === 'event' && entry.name === 'MessageChanged',
							),
							address: registry.address,
						},
					],
				} as never,
				config: {stream: {finality: 12}},
			});
			await indexer.indexToLatest();
			const port = connectToIndexerHost(
				indexer.mainThreadHost({query: graphqlQueryHandler()}),
				{watch: false},
			);
			const execute = workerExecutor(port);
			const tip = await execute({query: '{ total(first: 1) { greetings } }'});
			expect(tip.errors).toBeUndefined();
			expect(tip.data).toEqual({total: [{greetings: 2}]});
			const hash = tip.extensions?.blockHash;
			expect(typeof hash).toBe('string');
			const pinned = await execute({
				query:
					'query Q($block: BlockAddress!) { total(first: 1, block: $block) { greetings } }',
				variables: {block: {hash}},
			});
			expect(pinned.errors).toBeUndefined();
			expect(pinned.data).toEqual({total: [{greetings: 2}]});
			port.close();
			indexer.dispose?.();
		} finally {
			await chain.close();
			vi.unstubAllGlobals();
			vi.doUnmock('@etherfold/browser');
			vi.resetModules();
		}
	}, 60_000);
});
