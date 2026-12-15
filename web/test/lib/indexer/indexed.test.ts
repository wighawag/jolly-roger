// No `.svelte.` infix, so this runs in the `server` project: node, no DOM.
// The chain is hardhat's, in this process (`deployInProcess`), deployed by the
// repo's own deploy scripts; IndexedDB is `fake-indexeddb`.
import 'fake-indexeddb/auto';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import {
	connectToIndexerHost,
	createBrowserStateStore,
	createIndexerState,
} from '@etherfold/browser';
import {graphqlQueryHandler, workerExecutor} from '@etherfold/graphql/worker';
import {
	declareEntities,
	fromEntityProcessor,
	openForWriting,
	type EntityProcessor,
} from '@etherfold/processor-entities';
import {deployInProcess} from 'jolly-roger-contracts/utils/in-process-chain.js';
import {createIndexed, type IndexedValue} from '#lib/indexer/indexed.js';
import {announceHead, createHeads} from '#lib/indexer/heads.js';
import {
	StateQueryError,
	type StateFollowerSpec,
	type StateRead,
} from '#lib/indexer/follower.js';

/**
 * THE INDEXED STORE (`#lib/indexer/indexed.js`), on a host on this thread
 * folding the repo's own GreetingsRegistry: a toy processor counting every
 * greeting, so this file holds the store to the chain and not to the app's
 * processor (that is `test/lib/onchain/indexer.test.ts`).
 */

const entities = declareEntities([
	{name: 'total', id: 'id', fields: {greetings: 'integer'}},
]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const counting: EntityProcessor<any> = {
	entities,
	async onMessageChanged(state) {
		const row = (await state.get('total', {id: 'all'})) as
			{greetings: number} | undefined;
		state.set('total', {id: 'all'}, {greetings: (row?.greetings ?? 0) + 1});
	},
};

type Data = {greetings: number};

const totalFollower: StateFollowerSpec<'total', Data> = {
	parts: ['total'],
	partOf: {total: 'total'},
	async read(execute, _parts, {at}) {
		const result = await execute({
			query: `{ total(first: 1) { greetings } }`,
		});
		if (result.errors?.length) {
			throw new StateQueryError(result.errors[0].message, undefined);
		}
		const rows = (result.data as {total: {greetings: number}[]}).total;
		return {
			data: {greetings: Number(rows[0]?.greetings ?? 0)},
			block:
				typeof at === 'number' ? at : (result.extensions?.block ?? undefined),
			blockHash: result.extensions?.blockHash ?? undefined,
		} satisfies StateRead<Data>;
	},
};

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	while (cleanups.length) await cleanups.pop()!();
});

async function chainWithGreetings(count: number) {
	const chain = await deployInProcess();
	cleanups.push(chain.close);
	const registry = chain.env.get('GreetingsRegistry');
	const [first] = chain.env.unnamedAccounts;
	async function greet(message: string) {
		await chain.env.execute(
			registry as never,
			{
				functionName: 'setMessage',
				args: [message],
				account: first,
			} as never,
		);
	}
	for (let i = 0; i < count; i++) await greet(`hello ${i}`);
	const source = {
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
	};
	const store = await createBrowserStateStore(entities, {
		databaseName: `indexed-test-${Date.now()}-${Math.random()}`,
	});
	const indexer = createIndexerState({
		createState: async (_context, {signal}) => openForWriting(store, {signal}),
		createProcessor: (state) => fromEntityProcessor(counting)(state),
	});
	await indexer.init({
		provider: chain.provider as never,
		source: source as never,
		config: {stream: {finality: 12}},
	});
	await indexer.indexToLatest();
	cleanups.push(() => indexer.dispose?.());
	return {chain, greet, indexer, source};
}

async function until<T>(
	read: () => T,
	ok: (value: T) => boolean,
	what: string,
): Promise<T> {
	for (let i = 0; i < 300; i++) {
		const value = read();
		if (ok(value)) return value;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	throw new Error(`timed out waiting for ${what}`);
}

describe('an indexed store', () => {
	it("publishes the follower's read of what the host folded, and reads again when asked", async () => {
		const {chain, greet, indexer, source} = await chainWithGreetings(3);
		const indexed = createIndexed({
			provider: chain.provider as never,
			worker: {kind: 'live', name: 'indexed-test'},
			host: () => indexer.mainThreadHost({query: graphqlQueryHandler()}),
			source,
			finality: 12,
			follower: totalFollower,
		});
		let value: IndexedValue<Data> = {};
		const stop = indexed.subscribe((next) => (value = next));
		cleanups.push(stop);

		const first = await until(
			() => value,
			(v) => v.read !== undefined,
			'the first read',
		);
		expect(first.read?.data).toEqual({greetings: 3});
		expect(first.error).toBeUndefined();

		await greet('one more');
		await indexer.indexToLatest();
		await indexed.refresh();
		const again = await until(
			() => value,
			(v) => v.read?.data.greetings === 4,
			'the read after a fourth greeting',
		);
		expect(again.read?.data).toEqual({greetings: 4});
	}, 60_000);

	it('says a read failed, keeps the last good one, and clears the error once a read lands', async () => {
		const {chain, indexer, source} = await chainWithGreetings(2);
		let failNext = false;
		const flaky: StateFollowerSpec<'total', Data> = {
			...totalFollower,
			read: (...args) => {
				if (failNext) {
					failNext = false;
					return Promise.reject(
						new StateQueryError(
							'rows-examined-bound: too many',
							'rows-examined-bound',
						),
					);
				}
				return totalFollower.read(...args);
			},
		};
		const indexed = createIndexed({
			provider: chain.provider as never,
			worker: {kind: 'live', name: 'indexed-test'},
			host: () => indexer.mainThreadHost({query: graphqlQueryHandler()}),
			source,
			finality: 12,
			follower: flaky,
		});
		let value: IndexedValue<Data> = {};
		cleanups.push(indexed.subscribe((next) => (value = next)));
		await until(
			() => value,
			(v) => v.read !== undefined,
			'the first read',
		);

		failNext = true;
		await indexed.refresh();
		const failed = await until(
			() => value,
			(v) => v.error !== undefined,
			'the error',
		);
		expect(failed.error).toMatchObject({
			kind: 'query',
			message: 'rows-examined-bound: too many',
		});
		// the last good read stays: a failed read is not an empty state
		expect(failed.read?.data).toEqual({greetings: 2});

		await indexed.refresh();
		const recovered = await until(
			() => value,
			(v) => v.error === undefined,
			'the error to clear',
		);
		expect(recovered.read?.data).toEqual({greetings: 2});
	}, 60_000);

	it('starts nothing while its gate is closed, and starts once it opens', async () => {
		const {chain, indexer, source} = await chainWithGreetings(1);
		const gate = writable(false);
		let hosts = 0;
		const indexed = createIndexed({
			provider: chain.provider as never,
			worker: {kind: 'live', name: 'indexed-test'},
			host: () => {
				hosts++;
				return indexer.mainThreadHost({query: graphqlQueryHandler()});
			},
			source,
			finality: 12,
			follower: totalFollower,
			gate,
		});
		let value: IndexedValue<Data> = {};
		cleanups.push(indexed.subscribe((next) => (value = next)));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(hosts).toBe(0);
		expect(value).toEqual({});

		gate.set(true);
		const read = await until(
			() => value,
			(v) => v.read !== undefined,
			'the read once the gate opened',
		);
		expect(hosts).toBe(1);
		expect(read.read?.data).toEqual({greetings: 1});
	}, 60_000);

	it('starts no worker outside a browser', () => {
		let started = 0;
		const indexed = createIndexed({
			provider: {request: async () => undefined} as never,
			worker: {kind: 'live', name: 'indexed-test'},
			startWorker: () => {
				started++;
				throw new Error('no worker here');
			},
			source: {},
			finality: 12,
			follower: totalFollower,
		});
		expect(get(indexed)).toEqual({});
		expect(started).toBe(0);
	});

	it('is refused without a worker or a host', () => {
		expect(() =>
			createIndexed({
				provider: {request: async () => undefined} as never,
				worker: {kind: 'live', name: 'indexed-test'},
				source: {},
				finality: 12,
				follower: totalFollower,
			}),
		).toThrow(/needs the app's worker \(startWorker\) or a host/);
	});
});

/**
 * THE HOST RESTS AT THE TIP, AND A HEAD THE TAB'S OWN CHAIN ANNOUNCES CUTS THE
 * REST SHORT (`#lib/indexer/heads.js`). The host here drives itself as a
 * worker's does (`startAutoIndexing`, etherfold's four-second rest by default),
 * so a block mined after its first fold is found on its next poll unless
 * something wakes it.
 */
describe("an indexed store's wake", () => {
	/** How long the store took to read `greetings` after `act`, failing past `within` ms. */
	async function timeToRead(
		value: () => IndexedValue<Data>,
		greetings: number,
		within: number,
	): Promise<number> {
		const started = Date.now();
		while (Date.now() - started < within) {
			if (value().read?.data.greetings === greetings) {
				return Date.now() - started;
			}
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
		throw new Error(
			`the store did not read ${greetings} greetings within ${within} ms`,
		);
	}

	async function resting(count: number, intervalInSeconds?: number) {
		const setup = await chainWithGreetings(count);
		await setup.indexer.startAutoIndexing(intervalInSeconds);
		return setup;
	}

	it("folds a head its chain announces at once, without the host's rest at the tip", async () => {
		const {chain, greet, indexer, source} = await resting(2);
		const indexed = createIndexed({
			provider: chain.provider as never,
			// the default source: this tab's heads of the chain the source names
			worker: {kind: 'world', name: 'indexed-wake-test'},
			host: () => indexer.mainThreadHost({query: graphqlQueryHandler()}),
			source,
			finality: 12,
			follower: totalFollower,
		});
		let value: IndexedValue<Data> = {};
		cleanups.push(indexed.subscribe((next) => (value = next)));
		await until(
			() => value,
			(v) => v.read?.data.greetings === 2,
			'the first read',
		);
		// let the first cycle end, so the host is resting
		await new Promise((resolve) => setTimeout(resolve, 200));

		for (let n = 3; n <= 5; n++) {
			await greet(`mined in the tab ${n}`);
			announceHead(31337);
			// the rest is 4 s: well under it, every time
			expect(await timeToRead(() => value, n, 1500)).toBeLessThan(1500);
		}
	}, 60_000);

	it('wakes on the heads it is given', async () => {
		const {chain, greet, indexer, source} = await resting(1);
		const heads = createHeads();
		const indexed = createIndexed({
			provider: chain.provider as never,
			worker: {kind: 'world', name: 'indexed-wake-test'},
			host: () => indexer.mainThreadHost({query: graphqlQueryHandler()}),
			source,
			finality: 12,
			follower: totalFollower,
			heads: heads.of(31337),
		});
		let value: IndexedValue<Data> = {};
		cleanups.push(indexed.subscribe((next) => (value = next)));
		await until(
			() => value,
			(v) => v.read?.data.greetings === 1,
			'the first read',
		);
		await new Promise((resolve) => setTimeout(resolve, 200));
		await greet('woken by its own source');
		heads.announce(31337);
		expect(await timeToRead(() => value, 2, 1500)).toBeLessThan(1500);
	}, 60_000);

	it("folds on the app's own wake with `wake: 'on-demand'`, and on announced heads only through the backstop", async () => {
		const {chain, greet, indexer, source} = await resting(1, 10);
		const indexed = createIndexed({
			provider: chain.provider as never,
			worker: {kind: 'world', name: 'indexed-wake-test'},
			host: () => indexer.mainThreadHost({query: graphqlQueryHandler()}),
			source,
			finality: 12,
			follower: totalFollower,
			wake: 'on-demand',
			// a 10 s rest, so only the backstop can fold the announced block in time;
			// a long quiet window, so the backstop is told apart from the app's wake
			wakeBackstop: {idleMs: 1000, maxWaitMs: 2500},
		});
		let value: IndexedValue<Data> = {};
		cleanups.push(indexed.subscribe((next) => (value = next)));
		await until(
			() => value,
			(v) => v.read?.data.greetings === 1,
			'the first read',
		);
		await new Promise((resolve) => setTimeout(resolve, 200));

		// the app's own wake: at once, nothing announced
		await greet('a cycle ended');
		indexed.wake();
		expect(await timeToRead(() => value, 2, 800)).toBeLessThan(800);

		// an announced head with no app wake: not at once, but by the backstop
		await greet('a head nobody woke it for');
		announceHead(31337);
		await expect(timeToRead(() => value, 3, 700)).rejects.toThrow(
			/did not read 3 greetings within 700 ms/,
		);
		expect(await timeToRead(() => value, 3, 2500)).toBeLessThan(2500);
	}, 60_000);

	it('rests out its interval when nothing wakes it (`wake: false`), as before the wake existed', async () => {
		const {chain, greet, indexer, source} = await resting(1);
		const indexed = createIndexed({
			provider: chain.provider as never,
			worker: {kind: 'world', name: 'indexed-wake-test'},
			host: () => indexer.mainThreadHost({query: graphqlQueryHandler()}),
			source,
			finality: 12,
			follower: totalFollower,
			wake: false,
		});
		let value: IndexedValue<Data> = {};
		cleanups.push(indexed.subscribe((next) => (value = next)));
		await until(
			() => value,
			(v) => v.read?.data.greetings === 1,
			'the first read',
		);
		await new Promise((resolve) => setTimeout(resolve, 200));
		await greet('not announced to this store');
		announceHead(31337);
		// the announced head does not reach it: it waits for its rest (4 s)
		await expect(timeToRead(() => value, 2, 1500)).rejects.toThrow(
			/did not read 2 greetings within 1500 ms/,
		);
		expect(await timeToRead(() => value, 2, 6000)).toBeLessThan(6000);
	}, 60_000);

	it('still polls a chain nobody announces (a remote RPC), after its rest', async () => {
		// a one-second rest, so the test is short; the default is four
		const {chain, greet, indexer, source} = await resting(1, 1);
		const indexed = createIndexed({
			provider: chain.provider as never,
			worker: {kind: 'live', name: 'indexed-poll-test'},
			host: () => indexer.mainThreadHost({query: graphqlQueryHandler()}),
			source,
			finality: 12,
			follower: totalFollower,
		});
		let value: IndexedValue<Data> = {};
		cleanups.push(indexed.subscribe((next) => (value = next)));
		await until(
			() => value,
			(v) => v.read?.data.greetings === 1,
			'the first read',
		);
		await new Promise((resolve) => setTimeout(resolve, 200));
		await greet('found by polling');
		// nothing announced: the next poll finds it, within its rest and a fold
		expect(await timeToRead(() => value, 2, 5000)).toBeLessThan(5000);
	}, 60_000);
});

describe("an offline world's indexer host (`hostWorldIndexer`)", () => {
	/**
	 * The spec `hostWorldIndexer` hands etherfold's worker host, captured, and run
	 * here on this thread over hardhat's chain (its store, its stream keeper; the
	 * fold is the toy's, as in `chainWithGreetings` above): the world's store must
	 * answer the GraphQL a follower asks, a read pinned to a block hash included
	 * (a store that lacks etherfold's query reads answers every query
	 * `internal-error`, as the memory store did before etherfold 0.15).
	 */
	type Captured = {
		createState: Parameters<typeof createIndexerState>[0]['createState'];
		keepStream?: never;
	};

	async function worldHost(
		options: Omit<
			Parameters<typeof import('#lib/indexer/host.js').hostWorldIndexer>[0],
			'processor'
		>,
		worldName: string,
	): Promise<Captured> {
		vi.resetModules();
		const hosted: Captured[] = [];
		vi.doMock('@etherfold/browser', async (original) => ({
			...(await original<typeof import('@etherfold/browser')>()),
			hostIndexerInThisWorker: (spec: Captured) => {
				hosted.push(spec);
			},
		}));
		vi.stubGlobal('self', {name: worldName});
		try {
			const {hostWorldIndexer} = await import('#lib/indexer/host.js');
			hostWorldIndexer({processor: counting, ...options});
		} finally {
			vi.unstubAllGlobals();
			vi.doUnmock('@etherfold/browser');
			vi.resetModules();
		}
		expect(hosted).toHaveLength(1);
		return hosted[0];
	}

	async function greetings(
		chain: Awaited<ReturnType<typeof deployInProcess>>,
		messages: string[],
	) {
		const registry = chain.env.get('GreetingsRegistry');
		const [first] = chain.env.unnamedAccounts;
		for (const message of messages) {
			await chain.env.execute(
				registry as never,
				{functionName: 'setMessage', args: [message], account: first} as never,
			);
		}
		return {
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
		};
	}

	/** Index the chain with the captured spec, and read the total at the tip and pinned to that block's hash. */
	async function indexAndRead(
		spec: Captured,
		chain: Awaited<ReturnType<typeof deployInProcess>>,
		source: unknown,
	) {
		const indexer = createIndexerState(
			{
				createState: spec.createState,
				createProcessor: (state) => fromEntityProcessor(counting)(state),
			},
			spec.keepStream ? {keepStream: spec.keepStream} : {},
		);
		await indexer.init({
			provider: chain.provider as never,
			source: source as never,
			config: {stream: {finality: 12}},
		});
		await indexer.indexToLatest();
		const port = connectToIndexerHost(
			indexer.mainThreadHost({query: graphqlQueryHandler()}),
			{watch: false},
		);
		try {
			const execute = workerExecutor(port);
			const tip = await execute({query: '{ total(first: 1) { greetings } }'});
			expect(tip.errors).toBeUndefined();
			const hash = tip.extensions?.blockHash;
			expect(typeof hash).toBe('string');
			const pinned = await execute({
				query:
					'query Q($block: BlockAddress!) { total(first: 1, block: $block) { greetings } }',
				variables: {block: {hash}},
			});
			expect(pinned.errors).toBeUndefined();
			expect(pinned.data).toEqual(tip.data);
			return (tip.data as {total: {greetings: number}[]}).total[0]?.greetings;
		} finally {
			port.close();
			indexer.dispose?.();
		}
	}

	async function databaseNames(): Promise<string[]> {
		return (await indexedDB.databases()).map((d) => d.name!).sort();
	}

	it('keeps its state in memory by default, its stream on disk, and answers GraphQL, pinned reads included', async () => {
		const world = `myapp-world-${Date.now()}`;
		const spec = await worldHost({}, world);
		expect(spec.keepStream).toBeDefined();
		const chain = await deployInProcess();
		cleanups.push(chain.close);
		const source = await greetings(chain, ['one', 'two']);
		expect(await indexAndRead(spec, chain, source)).toBe(2);
		const names = (await databaseNames()).filter((n) => n.startsWith(world));
		// the stream, under the world's prefix (`deleteWorldIndex`), and no state store
		expect(names).toContain(`${world}-stream`);
		expect(
			names.filter(
				(n) => n !== `${world}-stream` && !n.startsWith(`${world}-snapshot-`),
			),
		).toEqual([]);

		// a reload: a fresh memory store over the kept stream lands on the same state
		await greetings(chain, ['three']);
		expect(await indexAndRead(await worldHost({}, world), chain, source)).toBe(
			3,
		);
	}, 60_000);

	it("keeps its state on IndexedDB with `stateStore: 'indexeddb'`", async () => {
		const world = `myapp-world-idb-${Date.now()}`;
		const spec = await worldHost({stateStore: 'indexeddb'}, world);
		expect(spec.keepStream).toBeUndefined();
		const chain = await deployInProcess();
		cleanups.push(chain.close);
		const source = await greetings(chain, ['one', 'two']);
		expect(await indexAndRead(spec, chain, source)).toBe(2);
		const names = (await databaseNames()).filter((n) => n.startsWith(world));
		expect(names).toHaveLength(1);
		expect(names[0]).not.toBe(`${world}-stream`);
	}, 60_000);
});
