/**
 * AN APP'S INDEXED STATE, as one store: an etherfold processor folding the
 * chain in a worker (`./host.ts`, through the app's worker entry), and this tab
 * reading it back through GraphQL with a follower (`./follower.ts`: one full
 * read, then only the parts whose entities moved).
 *
 * What it publishes is the follower's last read (`read`: the data and the one
 * block it is as of), the worker's own progress (`progress`, for a syncing
 * indicator), and why the indexed read should not be trusted right now
 * (`error`): the worker REFUSED this tab, the indexer STOPPED, a QUERY failed,
 * or the CHAIN refuses what the indexer asks and it gets no further. A
 * failed query keeps the last good read (a refused read is not an empty state)
 * and its error clears once a read lands, as the chain's does once the indexer
 * gets through (it goes on trying). A STOPPED INDEX IS STARTED AGAIN, from a new
 * worker and a few times (`./stopped.ts`), with the last read kept meanwhile:
 * its error is published once that did not help, and the app's bar then tells
 * the player. A refusal is not recovered here.
 * The chain's is known to the tab whose provider the indexer reads through: a
 * tab that reads what another one indexes only sees that nothing comes.
 *
 * IT IS READ BESIDE THE DIRECT READ, NEVER INSTEAD OF IT (the service-layers
 * spec's R6): an app adds an optional field from this store and keeps its own
 * chain read, so an indexer that is unreachable, refused or still syncing
 * leaves the app working, with that field absent (R2).
 *
 * THE WORKER READS THROUGH THE PROVIDER IT IS HANDED: the framework's
 * `connection.provider`, the app's RPC when there is one and the wallet's
 * otherwise. Give it the app's `chainFetchGate` as `gate` and it starts only
 * once the chain can be read, and stops when it no longer can.
 *
 * WOKEN BY THE HEADS A CHAIN IN THIS TAB ANNOUNCES (`./heads.ts`): a chain the
 * tab runs says when it mines, and the host folds the new block at once instead
 * of after its rest at the tip (four seconds). By default the store listens to
 * this tab's registry for the chain its `source` names (`source.chainId`), or
 * to `heads`. WHEN a head wakes it is the game's switch, `wake` (`./wake.ts`):
 * `'each-head'` by default, `'on-demand'` for a game that wakes it itself
 * (`wake()`, at the end of its cycle) with a backstop that never lets a head
 * wait long, `false` for none. A chain nobody announces, any remote one, is
 * polled as before.
 *
 * Started by its first subscriber, in the browser only (or on a test's
 * `host`), and stopped by its last.
 *
 * jolly-roger's; template-commit-reveal's `indexed-state.ts` is built on this
 * one, adding a game's cycle stamp and the mapping onto its state seam.
 */
import {
	connectToIndexerHost,
	createProgressReadable,
	dedicatedWorkerHost,
	type HostProgress,
	type IndexerPort,
} from '@etherfold/browser';
import {workerExecutor} from '@etherfold/graphql/worker';
import {get, readable, writable, type Readable} from 'svelte/store';
import type {EIP1193Provider} from 'viem';
import {logs} from 'named-logs';
import {
	createStateFollower,
	type Execute,
	type StateFollower,
	type StateFollowerSpec,
	type StateRead,
} from './follower';
import {tabHeads, type WakeSource} from './heads';
import {
	createWakePolicy,
	type WakeBackstop,
	type WakeMode,
	type WakePolicy,
} from './wake';
import {isLocalDevChainId} from '#lib/core/connection/dev-chain-id.js';
import {createRestarts, sayIndexStopped} from './stopped';
import type {IndexerWorker} from './worker-choice';

const logger = logs('indexer:indexed');

/** An etherfold host a port can join: a worker (`dedicatedWorkerHost`) or, in a test, `indexer.mainThreadHost()`. */
export type IndexerHost = Parameters<typeof connectToIndexerHost>[0];

/** Why the indexed read is not to be trusted now. */
export type IndexedError = {
	/**
	 * `refused`: the worker refused this tab; `stopped`: the indexer stopped, and
	 * starting it again did not help;
	 * `query`: a read failed; `chain`: the node refuses what the indexer asks, and it
	 * gets no further (it is still trying).
	 */
	readonly kind: 'refused' | 'stopped' | 'query' | 'chain';
	/** In the app's own words, and safe to show: the node's may hold its URL (`cause`). */
	readonly message: string;
	readonly cause?: unknown;
};

export type IndexedValue<Data> = {
	/** The last read, as of one block; absent until the first lands. */
	readonly read?: StateRead<Data>;
	/** The worker's own progress; absent until it has said. Its `failure` is the node's words, never to be shown: `error` is. */
	readonly progress?: HostProgress;
	readonly error?: IndexedError;
};

export type IndexedStore<Data> = Readable<IndexedValue<Data>> & {
	/** Read everything again (a no-op while nothing is subscribed). */
	refresh(): Promise<void>;
	/**
	 * Fold now: the app's own wake (a game's cycle ended), in any `wake` mode. A
	 * hint, a no-op while nothing is subscribed.
	 */
	wake(): void;
};

export type IndexedOptions<Part extends string, Data> = {
	/** The chain the worker folds: the framework's (`connection.provider`). */
	provider: EIP1193Provider;
	/** Which worker, and its name (`indexerWorkerFor`). */
	worker: IndexerWorker;
	/**
	 * The worker, started by the APP's code with a literal
	 * `new Worker(new URL('./x.worker.ts', import.meta.url), {type: 'module', name})`
	 * so the bundler sees the entry. A test hands `host` instead.
	 */
	startWorker?: (worker: IndexerWorker) => Worker;
	/** The host itself, when it is not a dedicated worker (a test's `mainThreadHost`). */
	host?: () => IndexerHost;
	/** What is indexed: the app's contracts and the events its processor folds. */
	source: unknown;
	/** The stream's finality: part of the digest a publication is found by. */
	finality: number;
	/** Where the publication index is, for a live chain whose snapshot job publishes one. */
	publication?: () => {locations: string[]} | undefined;
	/** The app's parts and how to read them. */
	follower: StateFollowerSpec<Part, Data>;
	/** Who is reading, for a part that depends on it (`accountPart`). */
	account?: Readable<string | undefined>;
	/** Run only while this is truthy (the app's `chainFetchGate`); always when left out. */
	gate?: Readable<boolean>;
	/**
	 * When an announced head wakes the host (`./wake.ts`): `'each-head'` (the
	 * default), `'on-demand'` (the app's `wake()`, with a backstop), or `false`.
	 */
	wake?: WakeMode;
	/** The on-demand backstop; `DEFAULT_WAKE_BACKSTOP` when left out. */
	wakeBackstop?: WakeBackstop;
	/** Where announced heads come from: this tab's heads of the source's chain when left out (`tabHeads`). */
	heads?: WakeSource;
};

/**
 * The heads a store listens to: the ones given, else this tab's heads of the
 * chain its source names (etherfold's `IndexingSource.chainId`, a decimal
 * string), else none.
 */
export function headsOf(
	options: Pick<IndexedOptions<string, unknown>, 'heads' | 'source'>,
): WakeSource | undefined {
	if (options.heads) return options.heads;
	const named = (options.source as {chainId?: unknown} | undefined)?.chainId;
	const chainId =
		typeof named === 'string' || typeof named === 'number'
			? Number(named)
			: NaN;
	return Number.isSafeInteger(chainId) ? tabHeads.of(chainId) : undefined;
}

/**
 * What the worker is told: what to index, and how.
 *
 * THE FIRST BLOCK IS CHECKED ONLY ON A DEV CHAIN, whose id serves many chains
 * (each start of a node is another). A public chain's id is its own, and a
 * public node may refuse its first block: publicnode's Sepolia does since
 * 2026-12-30, as an archive request, and the indexer then asked for it for ever
 * and indexed nothing. The source keeps its `genesisHash`, which is part of
 * what names the stream, so an index already stored stays good.
 */
export function indexerSettings(
	options: Pick<
		IndexedOptions<string, unknown>,
		'source' | 'finality' | 'worker' | 'publication'
	>,
) {
	const {chainId} = options.source as {chainId?: unknown};
	const publication =
		options.worker.kind === 'live' ? options.publication?.() : undefined;
	return {
		source: options.source as never,
		config: {
			stream: {finality: options.finality},
			...(isLocalDevChainId(Number(chainId)) ? {} : {skipGenesisCheck: true}),
		},
		// a world has no publication (nobody snapshots a chain in a tab)
		...(publication ? {publication} : {}),
	};
}

/** How long the indexer may get no further before the node's refusal is said. */
export const CHAIN_REFUSES_AFTER_MS = 15_000;

/**
 * The provider the worker reads through, telling of what the node refuses. The
 * worker retries a failed request for ever and reports nothing, and it is this
 * tab that asks for it, so this is where it can be seen.
 */
export function tellingOfRefusals(
	provider: EIP1193Provider,
	watch: {
		refused(error: unknown, method: string): void;
		answered(method: string): void;
	},
): EIP1193Provider {
	return {
		request: async (args: {method: string}) => {
			let answer: unknown;
			try {
				answer = await provider.request(args as never);
			} catch (error) {
				watch.refused(error, args.method);
				throw error;
			}
			watch.answered(args.method);
			return answer;
		},
	} as unknown as EIP1193Provider;
}

/**
 * WHEN WHAT A NODE REFUSES IS WORTH SAYING: once the indexer has got no further
 * for {@link CHAIN_REFUSES_AFTER_MS} since it last moved. One refusal may be all
 * there is (its first block), or they go on for ever (logs the node no longer
 * has). While the fold moves, a refusal is a hiccup the next poll recovers, and
 * so is one of a request the node answers since.
 */
export function createRefusalWatch(say: (error: unknown) => void) {
	let refusal: {error: unknown; method: string} | undefined;
	let stuck = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const sayIt = () => {
		if (stuck && refusal) say(refusal.error);
	};
	const moved = () => {
		refusal = undefined;
		stuck = false;
		clearTimeout(timer);
		timer = setTimeout(() => {
			stuck = true;
			sayIt();
		}, CHAIN_REFUSES_AFTER_MS);
	};
	moved();
	return {
		/** The indexer got further, or is at the tip. */
		moved,
		/** The node refused a request of its. */
		refused(error: unknown, method: string) {
			refusal = {error, method};
			sayIt();
		},
		/** The node answered a request of its. */
		answered(method: string) {
			if (refusal?.method === method) refusal = undefined;
		},
		stop: () => clearTimeout(timer),
	};
}

export function createIndexed<Part extends string, Data>(
	options: IndexedOptions<Part, Data>,
): IndexedStore<Data> {
	if (!options.startWorker && !options.host) {
		throw new Error(
			`an indexed store needs the app's worker (startWorker) or a host`,
		);
	}
	const value = writable<IndexedValue<Data>>({});
	let follower: StateFollower<Data> | undefined;
	let policy: WakePolicy | undefined;

	function connect(
		onConnect: (outcome: {accepted: boolean; error?: unknown}) => void,
		watch: Parameters<typeof tellingOfRefusals>[1],
	): IndexerPort {
		// A test's host is already initialised with its provider and source, and
		// lives on this thread: nothing to hand it, and nothing to watch.
		if (options.host) {
			return connectToIndexerHost(options.host(), {watch: false, onConnect});
		}
		const startWorker = options.startWorker!;
		return connectToIndexerHost(
			dedicatedWorkerHost(() => startWorker(options.worker)),
			{
				provider: tellingOfRefusals(options.provider, watch) as never,
				settings: indexerSettings(options),
				onConnect,
			},
		);
	}

	/** `startAgain`: whether the index that just stopped is being started again. */
	function start(startAgain: () => boolean): () => void {
		let stopped = false;
		/** The worker says it stopped more than once, and is heard once. */
		let heardStop = false;
		let startingAgain = false;
		let stopTelling: (() => void) | undefined;
		const fail = (error: IndexedError) => {
			if (!stopped) value.update((v) => ({...v, error}));
		};
		const refusals = createRefusalWatch((error) => {
			// an index that stopped asks the node for nothing any more
			if (heardStop || get(value).error) return;
			logger.error(`the node refuses what the indexer asks`, error);
			fail({
				kind: 'chain',
				message: 'the node refuses what the indexer asks',
				cause: error,
			});
		});
		// at the tip the fold waits for a block, which is not being stuck
		const watch = {
			refused(error: unknown, method: string) {
				if (get(value).progress?.phase !== 'at-tip') {
					refusals.refused(error, method);
				}
			},
			answered: refusals.answered,
		};
		const indexer = connect((outcome) => {
			if (!outcome.accepted) {
				logger.error(`the indexer worker refused this tab`, outcome.error);
				fail({
					kind: 'refused',
					message: 'the indexer refused this tab',
					cause: outcome.error,
				});
			}
		}, watch);
		const following = createStateFollower(
			options.follower,
			workerExecutor(indexer) as Execute,
			{
				onError: (error) => {
					logger.error(`state query failed`, error);
					// what fails on an index that stopped is the stop's doing
					if (heardStop) return;
					fail({kind: 'query', message: error.message, cause: error});
				},
			},
		);
		follower = following;
		following.onUpdate((read) => {
			if (stopped) return;
			value.update((v) => ({
				...v,
				read,
				// a read landed: a failed query is behind us, a refusal or a stop is not
				...(v.error?.kind === 'query' ? {error: undefined} : {}),
			}));
		});
		// subscribe last: a listener may be called before the code after it runs
		const progress = createProgressReadable(indexer);
		const stopProgress = progress.subscribe((next) => {
			if (stopped || next === undefined) return;
			const moved =
				next.phase === 'at-tip' ||
				next.lastToBlock !== get(value).progress?.lastToBlock;
			if (moved) refusals.moved();
			const stops = next.failure !== undefined && !heardStop;
			const startsAgain = stops && startAgain();
			if (stops) {
				heardStop = true;
				logger.error(
					startsAgain
						? `indexer stopped, starting it again`
						: `indexer stopped`,
					next.failure,
				);
				if (!startsAgain) stopTelling = sayIndexStopped();
				startingAgain = startsAgain;
			}
			// one that is started again is not said to have failed, in its progress
			// either, whose phase etherfold makes `refused` with the failure
			const {failure: _, ...going} = next;
			value.update((v) => ({
				...v,
				progress: startingAgain ? {...going, phase: 'loading'} : next,
				...(moved && v.error?.kind === 'chain' ? {error: undefined} : {}),
			}));
			if (stops && !startsAgain) {
				fail({
					kind: 'stopped',
					message: 'the indexer stopped',
					cause: next.failure,
				});
			}
		});
		indexer.onStateMoved((moved) => void following.moved(moved as never));
		// a hint: a refused wake (a closed port) is the next poll's to recover
		const wakes = createWakePolicy(
			options.wake ?? 'each-head',
			() => {
				if (!stopped) void indexer.wake().catch(() => undefined);
			},
			{backstop: options.wakeBackstop},
		);
		policy = wakes;
		const stopHeads =
			options.wake === false ? undefined : headsOf(options)?.(wakes.head);
		const stopAccount = options.account?.subscribe(
			(account) => void following.setAccount(account?.toLowerCase() ?? ''),
		);
		void following.refreshAll();
		return () => {
			stopped = true;
			stopTelling?.();
			refusals.stop();
			stopHeads?.();
			wakes.stop();
			if (policy === wakes) policy = undefined;
			stopAccount?.();
			stopProgress();
			progress.close();
			follower = undefined;
			void indexer.stopIndexing().catch(() => undefined);
			indexer.close();
		};
	}

	// Started by its first subscriber, in the browser only, while the gate is
	// open, and stopped by its last.
	const lifecycle = readable<IndexedValue<Data>>({}, (set) => {
		if (typeof window === 'undefined' && !options.host) return;
		const stopValue = value.subscribe(set);
		let stop: (() => void) | undefined;
		let restart: ReturnType<typeof setTimeout> | undefined;
		const restarts = createRestarts();
		const begin = () => {
			stop = start(() => {
				const wait = restarts.next();
				if (wait === undefined) return false;
				restart = setTimeout(() => {
					stop?.();
					begin();
				}, wait);
				return true;
			});
		};
		const run = (open: boolean) => {
			if (open && !stop) {
				// what an index that ended said of itself is not this one's
				value.update(({error: _, ...v}) => v);
				begin();
			} else if (!open && stop) {
				clearTimeout(restart);
				stop();
				stop = undefined;
			}
		};
		const stopGate = options.gate
			? options.gate.subscribe(run)
			: (run(true), undefined);
		return () => {
			stopGate?.();
			run(false);
			stopValue();
		};
	});

	return {
		subscribe: lifecycle.subscribe,
		async refresh() {
			await follower?.refreshAll();
		},
		wake() {
			policy?.demand();
		},
	};
}
