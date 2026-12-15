import 'fake-indexeddb/auto';
import {describe, expect, it, vi} from 'vitest';
import {declareEntities} from '@etherfold/processor-entities';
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
	it('folds into memory, keeps its stream on disk under the world, and opens no IndexedDB state store', async () => {
		vi.resetModules();
		const hosted: Record<string, unknown>[] = [];
		vi.doMock('@etherfold/browser', async (original) => ({
			...(await original<typeof import('@etherfold/browser')>()),
			hostIndexerInThisWorker: (spec: Record<string, unknown>) => {
				hosted.push(spec);
			},
		}));
		const before = indexedDB.databases ? await indexedDB.databases() : [];
		vi.stubGlobal('self', {name: 'myapp-world-1234567'});
		try {
			const {hostWorldIndexer, worldStreamDatabase} =
				await import('#lib/indexer/host.js');
			const entities = declareEntities([
				{name: 'total', id: 'id', fields: {greetings: 'integer'}},
			]);
			hostWorldIndexer({processor: {entities} as never});
			expect(hosted).toHaveLength(1);
			const spec = hosted[0] as {
				createState: (
					context: {stream: string},
					patience: {signal?: AbortSignal},
				) => Promise<{store: {capabilities?: unknown}}>;
				keepStream?: unknown;
			};
			expect(spec.keepStream).toBeDefined();
			expect(worldStreamDatabase('myapp-world-1234567')).toBe(
				'myapp-world-1234567-stream',
			);
			// `deleteWorldIndex` removes every database under the world's prefix
			expect(worldStreamDatabase('myapp-world-1234567')).toMatch(
				/^myapp-world-1234567-/,
			);
			await spec.createState({stream: 'some-stream'}, {});
			const after = indexedDB.databases ? await indexedDB.databases() : [];
			// the state is in memory: no database was opened for it
			expect(after.map((d) => d.name).sort()).toEqual(
				before.map((d) => d.name).sort(),
			);
		} finally {
			vi.unstubAllGlobals();
			vi.doUnmock('@etherfold/browser');
			vi.resetModules();
		}
	});
});
