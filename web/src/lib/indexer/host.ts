/**
 * WHERE AN APP'S INDEXER RUNS: the bodies of its two worker entries.
 *
 * An app keeps two files of its own, each about ten lines, because the bundler
 * has to see `new Worker(new URL(...))` and the processor's import in the
 * app's code (see `./README.md`):
 *
 * ```ts
 * // the app's indexer.worker.ts
 * import {hostLiveIndexer} from '#lib/indexer/host.js';
 * import {myProcessor} from './processor';
 * hostLiveIndexer({processor: myProcessor, databasePrefix: 'myapp', finality: 12});
 *
 * // the app's indexer.world.worker.ts
 * import {hostWorldIndexer} from '#lib/indexer/host.js';
 * import {myProcessor} from './processor';
 * hostWorldIndexer({processor: myProcessor});
 * ```
 *
 * `hostLiveIndexer` is a live chain's: ONE TAB INDEXES and the others read
 * (etherfold ADR-0097), under the election the tab names the worker by
 * (`./worker-choice.ts`, per deployment), and it starts from a published
 * snapshot when the tab hands it a publication. Its processor is either
 * IMPORTED (`processor`) or the PUBLISHED BUNDLE (`processorBundle`): a
 * published snapshot is keyed by the SHA-256 of the bundle's bytes, so an app
 * that publishes one runs the very bytes its snapshot job folded with, fetched
 * from the app's root (`appRoot`), and no other.
 *
 * `hostWorldIndexer` is an offline world's: no election (no other tab can read
 * this tab's chain), no publication (nobody snapshots a world), every database
 * named by the world (the worker's own name), and woken by the heads the
 * world's node announces (`./heads.ts`), so it does not rest at the tip. Where
 * its state lives is the game's switch, `stateStore` (see
 * {@link WorldIndexerOptions}): in memory by default, with the stream and a
 * snapshot now and then on disk, or on IndexedDB. Neither can disagree with the
 * restored chain: webevm appends each mined block to its log and awaits it
 * before the request returns, so nothing indexed holds a block the saved chain
 * lacks; after a reload the index is at most behind, and folds forward.
 *
 * GraphQL is answered in the worker, where the store is (etherfold ADR-0099);
 * the tab reads it with a follower (`./follower.ts`).
 *
 * Written first in stratagems (its `board/indexer.worker.ts` and
 * `indexer.embedded.worker.ts`).
 */
import {
	createBrowserStateStore,
	hostIndexerInThisWorker,
	keepStreamOnIndexedDB,
	type InstantiatedProcessorBundle,
} from '@etherfold/browser';
import {graphqlQueryHandler} from '@etherfold/graphql/worker';
import {createStore} from 'idb-keyval';
import {
	EntityEventProcessor,
	openForWriting,
	stateFactoriesFrom,
	type EntityProcessor,
} from '@etherfold/processor-entities';
import type {BootstrapOutcome} from '@etherfold/processor-entities';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyProcessor = EntityProcessor<any>;

/**
 * Where the app is served from, read off a worker's own URL: a published bundle
 * is a static file at the app's root, and the app is deployed under paths
 * nobody knows in advance (IPFS gateways), so no absolute path is right. A
 * built worker lives under SvelteKit's `_app/immutable/`; in development Vite
 * serves it from `src/`.
 */
export function appRoot(href: string = self.location.href): string {
	for (const marker of ['/_app/immutable/', '/src/lib/']) {
		const at = href.indexOf(marker);
		if (at >= 0) return href.slice(0, at + 1);
	}
	throw new Error(
		`cannot tell where the app is served from, given this worker's URL ${href}`,
	);
}

export type LiveIndexerOptions = (
	| {
			/** The processor, imported as a module (an app that publishes no snapshot). */
			processor: AnyProcessor;
			processorBundle?: undefined;
	  }
	| {
			processor?: undefined;
			/** The published bundle's URL, e.g. `new URL('processor.bundle.js', appRoot())`. */
			processorBundle: {url: URL};
	  }
) & {
	/** The app's word (`./worker-choice.ts`): the database is `<prefix>-<stream>`. */
	databasePrefix: string;
	/** The finality the stream runs under: a published snapshot inside the reorg window is refused. */
	finality: number;
	/** Told what installing a published snapshot did (a refusal is data, not an error). */
	onBootstrap?: (outcome: BootstrapOutcome) => void;
};

function processorOf(
	options: LiveIndexerOptions,
	bundle: InstantiatedProcessorBundle | undefined,
): AnyProcessor {
	if (options.processor) return options.processor;
	if (!bundle) {
		throw new Error(
			`the ${options.databasePrefix} worker runs the published processor bundle, and none arrived`,
		);
	}
	return bundle.processor as AnyProcessor;
}

/** The body of an app's live worker entry. */
export function hostLiveIndexer(options: LiveIndexerOptions): void {
	hostIndexerInThisWorker({
		...(options.processorBundle
			? {processorBundle: options.processorBundle}
			: {}),
		// THE STORE, named ONCE: `stateFactoriesFrom` derives both seats of the
		// tab election from this one constructor, so the reader always opens the
		// database the leader writes. One database per stream (source and stream
		// config), so a redeploy's source never lands in the rows of the previous
		// one.
		...stateFactoriesFrom({
			open: (context, entities) =>
				createBrowserStateStore(entities, {
					databaseName: `${options.databasePrefix}-${context.stream}`,
				}),
			...(options.processor ? {entities: options.processor.entities} : {}),
			finalityDepth: options.finality,
			onBootstrap: (outcome) => {
				options.onBootstrap?.(outcome);
				if (outcome.status === 'not-bootstrapped') {
					// said out loud: the tab then indexes from the start block
					console.warn(
						`the published snapshot was not installed (${outcome.reason}): indexing from the start block`,
					);
				}
			},
		}),
		createProcessor: (state, _context, bundle) =>
			new EntityEventProcessor(state, processorOf(options, bundle)),
		// ONE TAB INDEXES, THE OTHERS READ, named per deployment by the tab.
		tabElection: {name: self.name || options.databasePrefix},
		query: graphqlQueryHandler(),
	});
}

/**
 * WHERE A WORLD'S FOLDED STATE LIVES, the game's switch, one line of its own
 * world worker entry (`hostWorldIndexer({processor, stateStore: 'indexeddb'})`).
 *
 * - `'memory'` (the default): etherfold's memory store (`backend: 'memory'`),
 *   which answers GraphQL like a store on disk, with the fetched stream kept on
 *   IndexedDB (`<world>-stream`) and the state saved as a snapshot every
 *   `snapshotEveryBlocks` blocks (`<world>-snapshot-<stream>`), behind the fold.
 *   A fold writes no state to disk: on a Pixel 8a a heavy cycle folds in 15 ms
 *   woken once and 84 woken per block, against 103 and 259 on IndexedDB
 *   (etherfold `docs/spikes/what-the-fold-costs-to-write-on-a-phone/`). The
 *   price is the reload: it installs the last snapshot and re-folds the stream
 *   after it (decoding a game's fixed-size events is fast since etherfold
 *   0.15), and the state is this tab's alone.
 * - `'indexeddb'`: every block's state written to IndexedDB
 *   (`<world>-<stream>`), as before etherfold 0.15. For a game that would
 *   rather pay each fold than each reload (very long games), or that wants the
 *   folded state readable outside this tab.
 *
 * Every database is named under the world's prefix, so `deleteWorldIndex`
 * removes them with the world.
 */
export type WorldStateStore = 'memory' | 'indexeddb';

export type WorldIndexerOptions = {
	processor: AnyProcessor;
	/** Where the folded state lives: `'memory'` when left out. */
	stateStore?: WorldStateStore;
	/**
	 * The stream finality the tab asks for (`createIndexed`'s `finality`): the
	 * memory store's revert depth, and how far behind its tip a snapshot is cut.
	 * Defaults to {@link WORLD_FINALITY}.
	 */
	finality?: number;
	/** `'memory'` only: blocks between two snapshots ({@link WORLD_SNAPSHOT_EVERY_BLOCKS} when left out), `false` for none (every load re-folds the whole stream). */
	snapshotEveryBlocks?: number | false;
};

/** The finality the tree's games index with (`STREAM_FINALITY`). */
export const WORLD_FINALITY = 12;

/**
 * A snapshot every this many blocks, etherfold's recommendation for a world's
 * memory store (given to the tree's maintainer on 2026-12-16, from the
 * measures of etherfold `main` 701fed52,
 * `docs/spikes/what-the-fold-costs-to-write-on-a-phone/`): about 10 heavy
 * cycles of a 14-block game. A reload re-folds at most this many blocks after
 * the last snapshot, at about 0.4 ms a block at 6x CPU throttling, so about
 * 0.3 s with the stream read where a whole 150-cycle re-fold was 0.8 s; on a
 * Pixel 8a a 150-cycle heavy reload takes 453 ms with no snapshot and 126 ms
 * from one. A save (about 190 ms at 6x for that game, growing with the state)
 * runs behind the fold. A busy world can lower it and a quiet one turn
 * snapshots off (`snapshotEveryBlocks`).
 */
export const WORLD_SNAPSHOT_EVERY_BLOCKS = 140;

/** The IndexedDB database a world's stream is kept in (`'memory'`). */
export function worldStreamDatabase(worldName: string): string {
	return `${worldName}-stream`;
}

/** The body of an app's offline-world worker entry. */
export function hostWorldIndexer(options: WorldIndexerOptions): void {
	/** Given by the tab (`new Worker(url, {name})`): `<prefix>-world-<chainId>`. */
	const worldName = self.name;
	if (!worldName) {
		throw new Error(
			`an offline world's indexer worker was started without the world's name`,
		);
	}
	const entities = options.processor.entities;
	const createProcessor = (state: unknown) =>
		new EntityEventProcessor(state as never, options.processor);
	if (options.stateStore === 'indexeddb') {
		hostIndexerInThisWorker({
			createState: async (context, {signal}) =>
				openForWriting(
					await createBrowserStateStore(entities, {
						databaseName: `${worldName}-${context.stream}`,
					}),
					{signal},
				),
			createProcessor,
			query: graphqlQueryHandler(),
		});
		return;
	}
	const finalityDepth = options.finality ?? WORLD_FINALITY;
	const everyBlocks =
		options.snapshotEveryBlocks ?? WORLD_SNAPSHOT_EVERY_BLOCKS;
	hostIndexerInThisWorker({
		createState: async (context, {signal}) =>
			openForWriting(
				await createBrowserStateStore(entities, {
					backend: 'memory',
					finalityDepth,
					...(everyBlocks === false
						? {}
						: {
								snapshots: {
									databaseName: `${worldName}-snapshot-${context.stream}`,
									everyBlocks,
								},
							}),
				}),
				{signal},
			),
		keepStream: keepStreamOnIndexedDB(worldName, {
			store: createStore(worldStreamDatabase(worldName), 'stream'),
		}),
		createProcessor,
		query: graphqlQueryHandler(),
	});
}
