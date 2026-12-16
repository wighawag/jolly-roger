import {describe, expect, it, vi} from 'vitest';
import {
	appRoot,
	WORLD_FINALITY,
	WORLD_SNAPSHOT_EVERY_BLOCKS,
	type WorldIndexerOptions,
} from '#lib/indexer/host.js';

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

describe("an offline world's snapshot cadence (`hostWorldIndexer`)", () => {
	type Spec = {
		createState: (
			context: {stream: string},
			o: {signal: AbortSignal},
		) => Promise<unknown>;
	};

	/** The options `hostWorldIndexer` builds its memory store with, captured. */
	async function storeOptions(
		options: Omit<WorldIndexerOptions, 'processor'>,
	): Promise<Record<string, unknown>> {
		vi.resetModules();
		const hosted: Spec[] = [];
		const stores: Record<string, unknown>[] = [];
		vi.doMock('@etherfold/browser', async (original) => ({
			...(await original<typeof import('@etherfold/browser')>()),
			hostIndexerInThisWorker: (spec: Spec) => {
				hosted.push(spec);
			},
			createBrowserStateStore: async (
				_entities: unknown,
				storeOptions: Record<string, unknown>,
			) => {
				stores.push(storeOptions);
				return {};
			},
		}));
		vi.doMock('@etherfold/processor-entities', async (original) => ({
			...(await original<typeof import('@etherfold/processor-entities')>()),
			openForWriting: async (store: unknown) => store,
		}));
		vi.stubGlobal('self', {name: 'test-world-31337'});
		try {
			const {hostWorldIndexer} = await import('#lib/indexer/host.js');
			hostWorldIndexer({processor: {entities: {}} as never, ...options});
			expect(hosted).toHaveLength(1);
			await hosted[0].createState(
				{stream: 'abc'},
				{signal: new AbortController().signal},
			);
		} finally {
			vi.unstubAllGlobals();
			vi.doUnmock('@etherfold/browser');
			vi.doUnmock('@etherfold/processor-entities');
			vi.resetModules();
		}
		expect(stores).toHaveLength(1);
		return stores[0];
	}

	it("is a snapshot every 140 blocks, 12 behind the tip, by default (etherfold's measure)", async () => {
		expect(WORLD_SNAPSHOT_EVERY_BLOCKS).toBe(140);
		expect(WORLD_FINALITY).toBe(12);
		expect(await storeOptions({})).toEqual({
			backend: 'memory',
			finalityDepth: 12,
			snapshots: {
				databaseName: 'test-world-31337-snapshot-abc',
				everyBlocks: 140,
			},
		});
	});

	it("is the game's to change, or to turn off", async () => {
		expect(await storeOptions({snapshotEveryBlocks: 50, finality: 6})).toEqual({
			backend: 'memory',
			finalityDepth: 6,
			snapshots: {
				databaseName: 'test-world-31337-snapshot-abc',
				everyBlocks: 50,
			},
		});
		expect(await storeOptions({snapshotEveryBlocks: false})).toEqual({
			backend: 'memory',
			finalityDepth: 12,
		});
	});

	it("takes no snapshot with `stateStore: 'indexeddb'`", async () => {
		expect(await storeOptions({stateStore: 'indexeddb'})).toEqual({
			databaseName: 'test-world-31337-abc',
		});
	});
});
