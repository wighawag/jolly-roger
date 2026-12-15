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
 * this tab's chain), no publication (nobody snapshots a world), and its STATE IN
 * MEMORY (`MemoryStateStore`) with its STREAM ON DISK (`keepStreamOnIndexedDB`,
 * in a database named by the world: the worker's own name, then `-stream`). The
 * fold then costs no IndexedDB write but the stream's one append per fetch
 * (etherfold `docs/spikes/what-the-fold-costs-to-write-on-a-phone/`: on a Pixel
 * 8a a heavy cycle folds in 15 ms woken once per cycle, 84 woken per block,
 * against 103 and 259 on IndexedDB), and a reload re-folds the stored stream
 * without asking the chain for what it already answered (a few seconds for a
 * long heavy game, most of it decoding). A memory store is one tab's, which a
 * world already is. The stream cannot disagree with the restored chain: webevm
 * appends a mined block to its log and awaits it before the request returns,
 * so the stream never holds a block the saved chain lacks, and after a reload
 * it is at most behind, and the fold catches up. A world's indexer is woken by
 * the heads its node announces (`./heads.ts`), so it does not rest at the tip.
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
import {MemoryStateStore} from '@etherfold/state-store';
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
 * How many blocks below its tip a world's state keeps the versions of, for a
 * revert and for a read pinned to a recent block (the follower pins each
 * partial read to the block a signal named, and the fold may be a few blocks
 * further on by then). A world never reorganises, so it is not a finality but a
 * window, the node's own (`STATE_HISTORY_BLOCKS`, 64, in `with/embedded-chain`)
 * for the same reason: it only has to outlast milliseconds of mining. It must
 * be at least the stream finality the tab asks for (12 in the tree).
 */
export const WORLD_STATE_WINDOW = 64;

/** The IndexedDB database a world's stream is kept in, under the world's prefix so `deleteWorldIndex` removes it. */
export function worldStreamDatabase(worldName: string): string {
	return `${worldName}-stream`;
}

/** The body of an app's offline-world worker entry. */
export function hostWorldIndexer(options: {
	processor: AnyProcessor;
	/** Defaults to {@link WORLD_STATE_WINDOW}. */
	stateWindow?: number;
}): void {
	/** Given by the tab (`new Worker(url, {name})`): `<prefix>-world-<chainId>`. */
	const worldName = self.name;
	if (!worldName) {
		throw new Error(
			`an offline world's indexer worker was started without the world's name`,
		);
	}
	const finalityDepth = options.stateWindow ?? WORLD_STATE_WINDOW;
	hostIndexerInThisWorker({
		createState: async (_context, {signal}) =>
			openForWriting(
				await createBrowserStateStore(options.processor.entities, {
					backend: (entities) =>
						new MemoryStateStore(entities, {
							retention: 'revert-only',
							finalityDepth,
						}),
				}),
				{signal},
			),
		keepStream: keepStreamOnIndexedDB(worldName, {
			store: createStore(worldStreamDatabase(worldName), 'stream'),
		}),
		createProcessor: (state) =>
			new EntityEventProcessor(state as never, options.processor),
		query: graphqlQueryHandler(),
	});
}
