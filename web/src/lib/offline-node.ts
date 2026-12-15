import type {Endpoint} from 'comlink';
import type {SlimNode} from 'webevm';
import type {StartEmbeddedNodeParams, WorldNode} from '#lib/embedded/node.js';
import {loadWebevm, loadWebevmWorkerClient} from '#lib/embedded/webevm.js';
import {
	deleteWebSocketWorld,
	webSocketNodeFactory,
	type WebSocketNodeParams,
} from '#lib/embedded/websocket-node.js';
import type {OfflineNodeOptions} from './offline-node-host.js';

/**
 * WHERE THE OFFLINE WORLD'S NODE RUNS: in a Worker whenever there is one, so
 * that interpreting a commit, a 1.3M-gas reveal, the deploy or a poll of the
 * board never happens on the thread that draws the board; or OUTSIDE THE TAB,
 * on an EVM node reached over a loopback WebSocket (a native node, pagurus'
 * `evm_chain` module), when the app is given one (`webSocket`).
 *
 * Plugged in through the embedded node's `createNode` seam, which exists for
 * exactly this, so `#lib/embedded/index.js` does not know a Worker or a socket
 * is involved. Outside a browser (unit tests, SSR) there is no `Worker` and the
 * in-tab node stays on this thread, so the unit tests run the world exactly as
 * before.
 *
 * WEBEVM IS IMPORTED ONLY BY THE IN-TAB CHOICES, when their node is made
 * (`#lib/embedded/webevm.js`): a world on a WebSocket node never fetches it, and
 * a build made with `IN_TAB_CHAIN=false` carries none of it (`web/vite.in-tab-chain.ts`).
 *
 * ONE CHOICE PER NODE: the restore probe and the world's node each take their
 * own, so each can be waited on to be gone ({@link OfflineNodeChoice.released}).
 */
export type OfflineNodeChoice = {
	where: 'worker' | 'main-thread' | 'websocket';
	/** The factory to hand `startEmbeddedNode`. */
	createNode: NonNullable<StartEmbeddedNodeParams['createNode']>;
	/**
	 * ALWAYS UNDEFINED since every factory builds its own persistence (webevm is
	 * imported only when a node is made). Kept so an opener written before,
	 * which hands it to `startEmbeddedNode` beside `createNode` (a game's own
	 * copy of the opener), still compiles and behaves the same.
	 */
	persistence?: StartEmbeddedNodeParams['persistence'];
	/**
	 * Resolves once the node is gone for good: its Worker terminated, or its
	 * world closed on the WebSocket node, after every request sent to it has
	 * settled. Immediately on the main thread, and when no node was made.
	 */
	released(): Promise<void>;
	/**
	 * Forget the chain this choice persists (its database, or its world on the
	 * WebSocket node). Only once no node has it open: after {@link released}.
	 */
	forget(): Promise<void>;
};

/**
 * Forget the chain persisted in the IndexedDB database `db` (its base dump and
 * its log), from this thread. Only once no node has it open: see
 * {@link OfflineNodeChoice.released}.
 */
export async function forgetPersistedChain(db: string): Promise<void> {
	const {createIndexedDBPersistence} = await loadWebevm();
	await createIndexedDBPersistence({db}).clear();
}

/** What the client needs of a Worker. A parameter so a test can bring its own. */
export type WorkerLike = Endpoint & {terminate(): void};

/**
 * A node outside the tab: its URL and how to reach it. The world's name there
 * is the chain's database name, made safe for a file name, unless given.
 */
export type OfflineWebSocketNode = Omit<WebSocketNodeParams, 'world'> & {
	world?: string;
};

/** A database name as a WebSocket node's world name (letters, digits, `-`, `_`, `.`). */
export function worldNameOf(db: string): string {
	return db.replace(/[^A-Za-z0-9._-]/g, '-');
}

export function offlineWorldNode(params: {
	/**
	 * The IndexedDB database the chain persists in (on a WebSocket node, the
	 * world's name). `undefined` for a chain that is never persisted, which
	 * lives as long as its node: an in-tab one only.
	 */
	db: string | undefined;
	/** Defaults to a Worker running `./offline-node-worker.ts`, when `Worker` exists. */
	worker?: () => WorkerLike;
	/** Run the chain on this node outside the tab instead (no webevm at all). */
	webSocket?: OfflineWebSocketNode;
}): OfflineNodeChoice {
	if (params.webSocket) return webSocketChoice(params.db, params.webSocket);

	const makeWorker =
		params.worker ??
		(typeof Worker === 'undefined'
			? undefined
			: () =>
					new Worker(new URL('./offline-node-worker.ts', import.meta.url), {
						type: 'module',
					}));
	const forget = () =>
		params.db !== undefined
			? forgetPersistedChain(params.db)
			: Promise.resolve();
	if (!makeWorker) {
		const db = params.db;
		const createNode = (async (options) => {
			const webevm = await loadWebevm();
			return webevm.createNode({
				...options,
				...(db !== undefined
					? {persistence: webevm.createIndexedDBPersistence({db})}
					: {}),
			});
		}) as OfflineNodeChoice['createNode'];
		return {
			where: 'main-thread',
			createNode,
			released: () => Promise.resolve(),
			forget,
		};
	}

	let released: Promise<void> = Promise.resolve();
	const createNode = (async (options) => {
		const {persistence, engine, ...cloneable} = options ?? {};
		// HONEST EDGES: neither can be structured-cloned into a Worker, and both
		// would otherwise fail as an opaque `DataCloneError` deep in comlink.
		if (persistence !== undefined) {
			throw new Error(
				'the offline world builds its persistence inside the Worker: pass no `persistence` with a Worker-hosted node',
			);
		}
		if (engine !== undefined) {
			throw new Error('a Worker-hosted offline node takes no `engine`');
		}
		const {createWorkerNode} = await loadWebevmWorkerClient();
		const draining = drainingWorker(makeWorker());
		released = draining.terminated;
		let node: SlimNode;
		try {
			node = await createWorkerNode({
				...(cloneable as OfflineNodeOptions),
				...(params.db !== undefined ? {indexedDB: params.db} : {}),
				worker: draining.worker as unknown as Worker,
			} as Parameters<typeof createWorkerNode>[0]);
		} catch (error) {
			// A node that never started still leaves no Worker behind.
			draining.worker.terminate();
			throw error;
		}
		return draining.track(node);
	}) as OfflineNodeChoice['createNode'];

	return {where: 'worker', createNode, released: () => released, forget};
}

/**
 * THE WEBSOCKET CHOICE: the world opened by name on the node, closed when its
 * node is let go of (`#lib/embedded/websocket-node.js` says how, and what it
 * refuses). It persists every block itself, so a chain that is never persisted
 * is not something it offers.
 */
function webSocketChoice(
	db: string | undefined,
	node: OfflineWebSocketNode,
): OfflineNodeChoice {
	const world = node.world ?? (db !== undefined ? worldNameOf(db) : undefined);
	if (world === undefined) {
		throw new Error(
			'a WebSocket node keeps its world: give it a name (`db` or `webSocket.world`)',
		);
	}
	const factory = webSocketNodeFactory({...node, world});
	let released: Promise<void> = Promise.resolve();
	const createNode = (async (options) => {
		const made = await factory(options);
		released = made.released();
		return made as WorldNode;
	}) as OfflineNodeChoice['createNode'];
	return {
		where: 'websocket',
		createNode,
		released: () => released,
		forget: () => deleteWebSocketWorld({...node, world}),
	};
}

/**
 * THE WORKER IS TERMINATED ONLY ONCE EVERYTHING SENT TO IT HAS SETTLED.
 *
 * webevm's client terminates its Worker inside `dispose()`, right after the
 * node's own dispose. But a world is let go of as dispose THEN one more request
 * (`letGoOfWorld`, `#lib/embedded/claim.js`): that request is the "everything
 * is saved" barrier, since a webevm node serialises its requests and resolves
 * each only once its block is durable (since 0.11, its log record appended).
 * Terminated on the spot, the barrier would never be answered (the take-over
 * hangs) and a save still running in the Worker could be cut.
 *
 * So the client is handed this Worker, whose `terminate()` sends a barrier of
 * its own and terminates for real only once that, and every other request in
 * flight, has settled, one task later so the callers' continuations have run
 * (and any request they chain counts too). A request after that is refused at
 * once rather than posted to a Worker that will never answer.
 */
function drainingWorker(real: WorkerLike) {
	let pending = 0;
	let stopping = false;
	let gone = false;
	let node: SlimNode | undefined;
	let markTerminated: () => void = () => {};
	const terminated = new Promise<void>((resolve) => {
		markTerminated = resolve;
	});

	function settleLater(): void {
		if (!stopping || gone || pending > 0) return;
		setTimeout(() => {
			if (gone || pending > 0) return;
			gone = true;
			real.terminate();
			markTerminated();
		}, 0);
	}

	const counted =
		<A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
		async (...args: A): Promise<R> => {
			if (gone) throw new Error("the offline world's node has been disposed");
			pending++;
			try {
				return await fn(...args);
			} finally {
				pending--;
				settleLater();
			}
		};

	const worker: WorkerLike = {
		postMessage: (...args: Parameters<WorkerLike['postMessage']>) =>
			real.postMessage(...args),
		addEventListener: (...args: Parameters<WorkerLike['addEventListener']>) =>
			real.addEventListener(...args),
		removeEventListener: (
			...args: Parameters<WorkerLike['removeEventListener']>
		) => real.removeEventListener(...args),
		...(real.start ? {start: () => real.start?.()} : {}),
		terminate() {
			if (stopping) return;
			stopping = true;
			if (!node) {
				settleLater();
				return;
			}
			// The barrier: answered only after everything queued before it.
			void counted(() => node!.request({method: 'eth_blockNumber'}))().catch(
				() => undefined,
			);
		},
	};

	return {
		worker,
		terminated,
		track(inner: SlimNode): SlimNode {
			node = inner;
			return {
				...inner,
				request: counted((args) => inner.request(args)),
				mine: counted(() => inner.mine()),
				dumpState: counted(() => inner.dumpState()),
				loadState: counted((state) => inner.loadState(state)),
				getStateRoot: counted(() => inner.getStateRoot()),
				dispose: () => inner.dispose(),
			} as SlimNode;
		},
	};
}
