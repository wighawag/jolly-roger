import type {NodeOptions, SlimNode} from 'webevm';
import {
	connectJsonRpc,
	JsonRpcError,
	type ConnectJsonRpcOptions,
	type JsonRpcSocket,
} from './json-rpc-websocket.js';
import type {WorldNode} from './node.js';

/** A WebSocket world node, and when it is gone for good. */
export type WebSocketWorldNode = WorldNode & {
	/** Resolves once the world is closed and both sockets with it, after `dispose`. */
	released(): Promise<void>;
};

/**
 * A WORLD'S NODE OUTSIDE THE TAB: an EVM node on loopback, reached as JSON-RPC
 * over a WebSocket, behind the same `createNode` seam the in-tab node uses
 * (`startEmbeddedNode`), so the world, its deploy, its wallet and its indexer
 * do not know which one they run on.
 *
 * GENERIC, with one convention for the world's lifetime: the node's
 * `evmnode_openWorld {name, chainId, alloc, blockGasLimit, history, pinTime}`
 * opens (or reopens, by name) the world when the node is created, and
 * `evmnode_closeWorld` closes it on dispose (pagurus' `evm_chain` module, the
 * native node of conquest's spike 11, speaks it). A node without them (anvil,
 * a node started for one world) answers `-32601`, and the world is then
 * whatever chain it serves, which must be the chain id asked for.
 *
 * WHAT IT REFUSES: `mine`, `dumpState`, `loadState` and `getStateRoot`. Such a
 * node persists every block itself and reopens without replay, so there is no
 * dump to take or load, and nothing in the tree calls them on a live world.
 * Its own world methods are refused through `request` too: opening, closing or
 * deleting the world is the owner's (`dispose`, {@link deleteWebSocketWorld}),
 * never a caller's, as `dumpState` is not reachable off the in-tab provider.
 *
 * ITS WAKE: the node's `evmnode_waitForHead [known, timeoutMs]`, a long poll
 * that answers as soon as a block above `known` exists, on a SECOND socket
 * (a node answers one socket's requests in order, so a waiting poll would hold
 * up every request behind it). A node that has it tells its own heads
 * (`onNewHead`, and `ownHeads` for `startEmbeddedNode`, which then announces
 * those instead of guessing from the requests it saw), the blocks the tab did
 * not mine included; one without it is announced after each request that
 * moved the head, as the in-tab node is.
 *
 * LETTING GO: `dispose()` stops the wake and closes the world behind every
 * request already sent, and resolves once it is closed, so it is itself the
 * barrier `letGoOfWorld` asks for (the in-tab Worker needs one more request,
 * `#lib/offline-node.js`); that request, `eth_blockNumber`, is answered with
 * the head the world was closed at, and any other request after `dispose` is
 * refused.
 */
export type WebSocketNodeParams = {
	/** The node's WebSocket URL (`ws://127.0.0.1:<port>/...`, with any token it needs). */
	url: string;
	/**
	 * The world's name on the node: a database of its own there, reopened by
	 * name. Letters, digits, `-`, `_` and `.`.
	 */
	world: string;
	/** Every block's timestamp, for a node that pins time. Unset: the node's clock. */
	pinTime?: number;
	/** How long one wake poll waits before asking again (default 25 s; pagurus caps it at 30). */
	waitForHeadMs?: number;
	/** How the sockets are opened. A test or a runtime brings its own WebSocket here. */
	connect?: (url: string) => Promise<JsonRpcSocket>;
} & ConnectJsonRpcOptions;

/** The node's own methods a caller may not send: the world's lifetime is its owner's. */
const OWNER_METHODS: ReadonlySet<string> = new Set([
	'evmnode_openWorld',
	'evmnode_closeWorld',
	'evmnode_deleteWorld',
	'tablenode_openWorld',
	'tablenode_closeWorld',
	'tablenode_deleteWorld',
]);

/**
 * The node's own methods that move no nonce and rewind nothing: what the fast
 * path (`#lib/core/connection/fast-path.js`) is told is harmless.
 */
export const WEBSOCKET_NODE_HARMLESS: readonly string[] = [
	'evmnode_waitForHead',
	'evmnode_stats',
	'evmnode_checkpoint',
];

function isMethodNotFound(error: unknown): boolean {
	return (
		typeof error === 'object' &&
		error !== null &&
		(error as {code?: unknown}).code === -32601
	);
}

function quantity(value: bigint | number): string {
	return `0x${value.toString(16)}`;
}

function refused(what: string): Promise<never> {
	return Promise.reject(
		new Error(
			`${what} is not available on a WebSocket node: it persists every block itself and reopens without replay`,
		),
	);
}

/**
 * The `createNode` factory for `startEmbeddedNode`: opens the sockets and the
 * world, and resolves with the node once the chain answers with the chain id
 * asked for.
 */
export function webSocketNodeFactory(
	params: WebSocketNodeParams,
): (options?: NodeOptions) => Promise<WebSocketWorldNode> {
	const connect =
		params.connect ??
		((url: string) =>
			connectJsonRpc(
				url,
				params.WebSocket ? {WebSocket: params.WebSocket} : {},
			));
	return async (options = {}) => {
		const chainId = options.chainId;
		if (chainId === undefined) {
			throw new Error('a WebSocket world node needs the chain id it serves');
		}
		const socket = await connect(params.url);
		try {
			return await openWorld(socket, connect, params, options, chainId);
		} catch (error) {
			socket.close();
			throw error;
		}
	};
}

async function openWorld(
	socket: JsonRpcSocket,
	connect: (url: string) => Promise<JsonRpcSocket>,
	params: WebSocketNodeParams,
	options: NodeOptions,
	chainId: number,
): Promise<WebSocketWorldNode> {
	const alloc = Object.fromEntries(
		Object.entries(options.initialBalances ?? {}).map(([address, balance]) => [
			address,
			quantity(balance as bigint),
		]),
	);
	const history =
		options.stateHistory && typeof options.stateHistory === 'object'
			? (options.stateHistory as {blocks?: number}).blocks
			: undefined;
	let managed = true;
	try {
		await socket.request({
			method: 'evmnode_openWorld',
			params: [
				{
					name: params.world,
					chainId: quantity(chainId),
					alloc,
					...(options.blockGasLimit !== undefined
						? {blockGasLimit: quantity(options.blockGasLimit)}
						: {}),
					...(history !== undefined ? {history: quantity(history)} : {}),
					...(params.pinTime !== undefined
						? {pinTime: quantity(params.pinTime)}
						: {}),
				},
			],
		});
	} catch (error) {
		if (!isMethodNotFound(error)) throw error;
		// A node that serves one chain and has no worlds: that chain is the world.
		managed = false;
	}
	try {
		return await serve(socket, connect, params, chainId, managed);
	} catch (error) {
		// Opened but not handed out: nobody would close it otherwise.
		if (managed) {
			await socket.request({method: 'evmnode_closeWorld'}).catch(() => {});
		}
		throw error;
	}
}

async function serve(
	socket: JsonRpcSocket,
	connect: (url: string) => Promise<JsonRpcSocket>,
	params: WebSocketNodeParams,
	chainId: number,
	managed: boolean,
): Promise<WebSocketWorldNode> {
	const served = Number(
		BigInt((await socket.request({method: 'eth_chainId'})) as string),
	);
	if (served !== chainId) {
		throw new Error(
			`the WebSocket node serves chain ${served}, not the world's chain ${chainId}`,
		);
	}

	// THE WAKE, probed once: a poll that returns at once (timeout 0) tells
	// whether the node has it, on the socket the wake will use.
	let wake: JsonRpcSocket | undefined;
	let head = BigInt(
		(await socket.request({method: 'eth_blockNumber'})) as string,
	);
	try {
		wake = await connect(params.url);
		await wake.request({
			method: 'evmnode_waitForHead',
			params: [quantity(head), 0],
		});
	} catch (error) {
		wake?.close();
		wake = undefined;
		if (!isMethodNotFound(error)) throw error;
	}

	const listeners = new Set<(head: {number: number; hash: string}) => void>();
	let stopping = false;
	/** The wake is running: false from the start without one, or once it ends. */
	let waking = wake !== undefined;
	/** The head when the world was closed: what the let-go barrier is answered. */
	let closing: Promise<string> | undefined;
	let markReleased: () => void = () => {};
	const released = new Promise<void>((resolve) => {
		markReleased = resolve;
	});

	async function watch(sock: JsonRpcSocket): Promise<void> {
		const timeout = params.waitForHeadMs ?? 25_000;
		while (!stopping) {
			let next: bigint;
			try {
				next = BigInt(
					(await sock.request({
						method: 'evmnode_waitForHead',
						params: [quantity(head), timeout],
					})) as string,
				);
			} catch (error) {
				// Disposed, or the wake's socket or poll failed. In the second case
				// the world is announced after its requests from now on
				// (`ownHeads` turns false), rather than not at all.
				waking = false;
				if (!stopping) {
					// A block the lost poll would have reported may have no other
					// announce: one spare costs at most one more fold.
					for (const listener of [...listeners]) {
						try {
							listener({number: Number(head), hash: ''});
						} catch {
							// a hint
						}
					}
					console.warn(
						"the world's WebSocket node lost its wake; announcing after requests instead",
						error,
					);
				}
				return;
			}
			if (stopping) return;
			if (next > head) {
				head = next;
				for (const listener of [...listeners]) {
					try {
						listener({number: Number(next), hash: ''});
					} catch {
						// a hint: one listener's failure is not another's
					}
				}
			}
		}
	}
	if (wake) void watch(wake);

	/**
	 * Close the world, BEHIND everything already sent on the socket (a node
	 * answers one socket in order, and each block only once it is saved), so
	 * once this resolves every write accepted before it is durable and the
	 * world is closed: a tab that takes the world over next opens it after this
	 * close, never before it (`evmnode_closeWorld` closes whatever is open).
	 */
	async function close(): Promise<string> {
		wake?.close();
		let last = quantity(head);
		try {
			last = (await socket.request({method: 'eth_blockNumber'})) as string;
			if (managed) await socket.request({method: 'evmnode_closeWorld'});
		} catch {
			// the node is gone already: nothing is open on it
		} finally {
			socket.close();
			markReleased();
		}
		return last;
	}

	async function request(args: {
		method: string;
		params?: unknown;
	}): Promise<unknown> {
		if (closing) {
			// THE LET-GO BARRIER (`letGoOfWorld`: dispose, then `eth_blockNumber`)
			// is answered once the close is done, with the head the world was
			// closed at, which is all it asks: everything sent before it is saved.
			if (args.method === 'eth_blockNumber') return closing;
			throw new Error("the world's WebSocket node has been disposed");
		}
		if (OWNER_METHODS.has(args.method)) {
			throw new JsonRpcError({
				code: -32601,
				message: `${args.method} is the world owner's, not a caller's`,
			});
		}
		return socket.request(args);
	}

	const node: WebSocketWorldNode = {
		request: request as SlimNode['request'],
		mine: () => refused('mine'),
		dumpState: () => refused('dumpState'),
		loadState: () => refused('loadState'),
		getStateRoot: () => refused('getStateRoot'),
		serveOn: () => refused('serveOn'),
		onNewHead(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		onConsoleLog() {
			throw new Error('a WebSocket world node reports no console.log');
		},
		computeStateRoot: false,
		senderMode: 'recover',
		engine: {id: 'json-rpc-websocket'},
		get ownHeads() {
			return waking;
		},
		released: () => released,
		async dispose() {
			if (!closing) {
				stopping = true;
				listeners.clear();
				closing = close();
			}
			await closing;
		},
	};
	return node;
}

/**
 * Delete the world named `world` on the node at `url` (its database there),
 * from a socket of its own. Only once no node has it open: see `released`.
 * A node without worlds (`-32601`) has nothing to delete.
 */
export async function deleteWebSocketWorld(
	params: Pick<WebSocketNodeParams, 'url' | 'world' | 'connect' | 'WebSocket'>,
): Promise<void> {
	const socket = await (
		params.connect ??
		((url: string) =>
			connectJsonRpc(
				url,
				params.WebSocket ? {WebSocket: params.WebSocket} : {},
			))
	)(params.url);
	try {
		await socket.request({
			method: 'evmnode_deleteWorld',
			params: [params.world],
		});
	} catch (error) {
		if (!isMethodNotFound(error)) throw error;
	} finally {
		socket.close();
	}
}
