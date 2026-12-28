import {expose, type Endpoint} from 'comlink';
import type {NodeOptions} from 'webevm';

/**
 * THE WORKER SIDE OF THE OFFLINE WORLD'S NODE: webevm's own worker api, with
 * the one thing it cannot be handed from the page built here instead.
 *
 * `createWorkerNode` structured-clones the node's options into the Worker, and
 * a persistence adapter is an object with methods, so it cannot cross (a
 * `DataCloneError`); `exposeNode`'s host options only take an engine. So the
 * page sends the DATABASE NAME, which is a string and clones, and the adapter
 * is built on the thread that will use it. Everything else passes through to
 * webevm's api unchanged, which is what keeps the proxy it hands back the one
 * `Required<SlimNode>` proxy webevm maintains rather than a copy of it.
 *
 * Its own module rather than the Worker entry itself, so a test can expose it
 * on one end of a `MessageChannel` and drive it with the real client.
 *
 * WEBEVM IS IMPORTED WHEN THE FIRST NODE IS MADE, not with the module: the api
 * must be exposed at once (below), and the Worker's own bundle then holds
 * webevm in a chunk of its own (the plan's EC3, which made every import of
 * webevm dynamic; `#lib/embedded/webevm.js` says why).
 */
export type OfflineNodeOptions = Omit<NodeOptions, 'persistence' | 'engine'> & {
	/** Persist the chain in the IndexedDB database of this name, in the Worker. */
	indexedDB?: string;
};

/**
 * The traces the Solidity debugger asks for, where there is one: in development, and in
 * a build made with `SOLIDITY_DEBUGGER=true` (`#lib/debug/solidity/enabled.js`). The
 * condition stays on the imports, or a bundler keeps the WebAssembly in every build.
 */
const debugTrace =
	import.meta.env.DEV || import.meta.env.SOLIDITY_DEBUGGER
		? async () => {
				const [{debugTracer}, {default: wasm}] = await Promise.all([
					import('webevm/debug-trace'),
					import('evm2-wasm/evm2.wasm?url'),
				]);
				return debugTracer({wasm: new URL(wasm, self.location.origin)});
			}
		: undefined;

export function offlineNodeApi() {
	let loading:
		| Promise<{
				api: ReturnType<
					typeof import('webevm/worker-host').createNodeWorkerApi
				>;
				createIndexedDBPersistence: typeof import('webevm').createIndexedDBPersistence;
		  }>
		| undefined;
	function load() {
		loading ??= Promise.all([
			import('webevm/worker-host'),
			import('webevm'),
		]).then(([host, webevm]) => ({
			api: host.createNodeWorkerApi({debugTrace}),
			createIndexedDBPersistence: webevm.createIndexedDBPersistence,
		}));
		return loading;
	}
	return {
		// webevm's own `createNode` is async too, and comlink awaits a result
		// before it marks a proxy, so the node crosses exactly as before.
		async createNode(options: OfflineNodeOptions) {
			const {indexedDB, ...rest} = options;
			const loaded = await load();
			return loaded.api.createNode({
				...rest,
				...(indexedDB
					? {persistence: loaded.createIndexedDBPersistence({db: indexedDB})}
					: {}),
			});
		},
	};
}

/**
 * Expose the api on `endpoint` (the Worker's own scope by default). Called
 * synchronously at the entry's module scope, with nothing awaited before it:
 * webevm measured that a Worker module awaiting first can lose the page's
 * first message (`webevm/worker-host`, `exposeNode`).
 */
export function exposeOfflineNode(endpoint?: Endpoint): void {
	expose(offlineNodeApi(), endpoint);
}
