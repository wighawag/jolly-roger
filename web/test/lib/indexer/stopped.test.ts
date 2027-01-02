// No `.svelte.` infix, so this runs in the `server` project: node, no DOM.
import 'fake-indexeddb/auto';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import {createBrowserStateStore, createIndexerState} from '@etherfold/browser';
import {graphqlQueryHandler} from '@etherfold/graphql/worker';
import {
	declareEntities,
	fromEntityProcessor,
	openForWriting,
	type EntityProcessor,
} from '@etherfold/processor-entities';
import {deployInProcess} from 'jolly-roger-contracts/utils/in-process-chain.js';
import {createIndexed, type IndexedValue} from '#lib/indexer/indexed.js';
import {
	createRestarts,
	indexStopped,
	RESTART_AFTER_MS,
	RESTARTS_FORGOTTEN_AFTER_MS,
} from '#lib/indexer/stopped.js';

/** How often an index of the store under test has stopped. */
const stops = vi.hoisted(() => ({count: 0}));

/** The waits of the store under test, short: what they are is the first suite's. */
vi.mock('#lib/indexer/stopped.js', async (original) => {
	const real = await original<typeof import('#lib/indexer/stopped.js')>();
	return {
		...real,
		createRestarts: (now?: () => number) => {
			const restarts = real.createRestarts(now);
			return now
				? restarts
				: {
						next() {
							stops.count++;
							return restarts.next() === undefined ? undefined : 20;
						},
					};
		},
	};
});

describe('how often a stopped index is started again', () => {
	it('waits longer each time, then no more', () => {
		const restarts = createRestarts(() => 0);
		const waits = RESTART_AFTER_MS.map(() => restarts.next());
		expect(waits).toEqual([...RESTART_AFTER_MS]);
		expect([...waits].sort((a, b) => a! - b!)).toEqual(waits);
		expect(restarts.next()).toBeUndefined();
	});

	it('starts over once one has run for long', () => {
		let now = 0;
		const restarts = createRestarts(() => now);
		for (const _ of RESTART_AFTER_MS) restarts.next();
		now += RESTARTS_FORGOTTEN_AFTER_MS / 2;
		expect(restarts.next()).toBeUndefined();
		now += RESTARTS_FORGOTTEN_AFTER_MS;
		expect(restarts.next()).toBe(RESTART_AFTER_MS[0]);
	});
});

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

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	while (cleanups.length) await cleanups.pop()!();
});

/**
 * An app's indexed store whose worker's store refuses its writes for the first
 * `broken` starts, as etherfold's does for good on a block applied twice. Each
 * start is a new host over its own store, as each new worker is a new engine.
 */
async function anIndexThatStops(broken: number) {
	const gate = writable(true);
	let readsFail = false;
	const chain = await deployInProcess();
	cleanups.push(chain.close);
	const registry = chain.env.get('GreetingsRegistry');
	await chain.env.execute(
		registry as never,
		{
			functionName: 'setMessage',
			args: ['hello'],
			account: chain.env.unnamedAccounts[0],
		} as never,
	);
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
	let starts = 0;
	const host = () => {
		const refuses = ++starts <= broken;
		const indexer = createIndexerState({
			createState: async (_context, {signal}) => {
				const store = await openForWriting(
					await createBrowserStateStore(entities, {
						databaseName: `stopped-test-${starts}-${Math.random()}`,
					}),
					{signal},
				);
				if (!refuses) return store;
				const refuse = async () => {
					throw Object.assign(
						new Error(
							'block 1 is already recorded, at http://node/?key=s3cret',
						),
						{name: 'StoreWriteRefusedError', retryable: false},
					);
				};
				return new Proxy(store, {
					get: (target, key) =>
						key === 'applyBlock' || key === 'applyBlocksAtomically'
							? refuse
							: typeof Reflect.get(target, key) === 'function'
								? (Reflect.get(target, key) as () => unknown).bind(target)
								: Reflect.get(target, key),
				});
			},
			createProcessor: (state) => fromEntityProcessor(counting)(state),
		});
		cleanups.push(() => indexer.dispose?.());
		void indexer
			.init({
				provider: chain.provider as never,
				source: source as never,
				config: {stream: {finality: 12}},
			})
			.then(() => indexer.startAutoIndexing(0.05))
			.catch(() => undefined);
		return indexer.mainThreadHost({query: graphqlQueryHandler()});
	};
	const indexed = createIndexed<'total', {greetings: number}>({
		provider: chain.provider as never,
		worker: {kind: 'live', name: 'stopped-test'},
		host,
		source,
		finality: 12,
		gate,
		follower: {
			parts: ['total'],
			partOf: {total: 'total'},
			async read(execute) {
				if (readsFail) throw new Error('the query failed');
				const result = await execute({
					query: `{ total(first: 1) { greetings } }`,
				});
				const rows = (result.data as {total: {greetings: number}[]}).total;
				return {
					data: {greetings: Number(rows[0]?.greetings ?? 0)},
					block: result.extensions?.block ?? undefined,
				};
			},
		},
	});
	const seen: IndexedValue<{greetings: number}>[] = [];
	const stop = indexed.subscribe((value) => seen.push(value));
	cleanups.push(stop);
	return {
		seen,
		starts: () => starts,
		stop,
		gate,
		refresh: indexed.refresh,
		failReads: (fail: boolean) => (readsFail = fail),
	};
}

describe('an index that stopped', () => {
	it('is started again, and the player is told nothing when that helps', async () => {
		const {seen, starts} = await anIndexThatStops(2);
		await vi.waitFor(
			() => expect(seen.at(-1)?.read?.data).toEqual({greetings: 1}),
			{timeout: 20_000, interval: 20},
		);
		expect(starts()).toBe(3);
		expect(seen.filter((value) => value.error?.kind === 'stopped')).toEqual([]);
		// nor does its progress, which a page may show
		expect(seen.filter((value) => value.progress?.failure)).toEqual([]);
		expect(seen.filter((value) => value.progress?.phase === 'refused')).toEqual(
			[],
		);
		expect(get(indexStopped)).toBe(false);
	}, 60_000);

	it('is given up after its tries, and then the player is told, in our words', async () => {
		const {seen, starts, stop, refresh, failReads} =
			await anIndexThatStops(Infinity);
		await vi.waitFor(() => expect(seen.at(-1)?.error?.kind).toBe('stopped'), {
			timeout: 20_000,
			interval: 20,
		});
		expect(starts()).toBe(1 + RESTART_AFTER_MS.length);
		expect(seen.at(-1)?.error?.message).toBe('the indexer stopped');
		expect(seen.at(-1)?.progress?.failure).toBeDefined();
		expect(get(indexStopped)).toBe(true);

		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(starts(), 'nothing starts it again').toBe(
			1 + RESTART_AFTER_MS.length,
		);
		// a query that fails since, and one that lands, say nothing of the stop
		failReads(true);
		await refresh();
		expect(seen.at(-1)?.error?.kind).toBe('stopped');
		failReads(false);
		await refresh();
		expect(seen.at(-1)?.error?.kind).toBe('stopped');
		// the page is left: what it said goes with it
		stop();
		expect(get(indexStopped)).toBe(false);
	}, 60_000);

	it.each(['at once', 'a moment later'])(
		'is not started again when the gate shuts %s, and is when it opens',
		async (when) => {
			const before = stops.count;
			const {seen, starts, gate} = await anIndexThatStops(1);
			await new Promise<void>((resolve) => {
				const shut = () => {
					gate.set(false);
					resolve();
				};
				// what is published as the index stops is heard at once
				const push = seen.push.bind(seen);
				let heard = false;
				seen.push = (value) => {
					const length = push(value);
					if (heard || stops.count === before) return length;
					heard = true;
					if (when === 'at once') shut();
					else setTimeout(shut, 1);
					return length;
				};
			});
			await new Promise((resolve) => setTimeout(resolve, 200));
			expect(starts()).toBe(1);
			gate.set(true);
			await vi.waitFor(
				() => expect(seen.at(-1)?.read?.data).toEqual({greetings: 1}),
				{timeout: 20_000, interval: 20},
			);
			expect(starts()).toBe(2);
		},
		60_000,
	);
});
