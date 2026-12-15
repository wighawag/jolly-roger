import type {EIP1193ProviderLike} from './types.js';

/**
 * JSON-RPC 2.0 OVER ONE WEBSOCKET, as an EIP-1193 surface: what the offline
 * world speaks to a node outside the tab (a native node on loopback, pagurus'
 * `evm_chain` module or any EVM node that serves a WebSocket).
 *
 * WHY OUR OWN rather than `@pagurus/client`'s `connectJsonRpc` (embedded-chain
 * plan, EC3): the seam is any loopback EVM node, not one shell, so the template
 * takes no dependency on the shell's package; a page inside pagurus finds the
 * URL with that package (`moduleEndpoint('chain', 'ws')`, which adds the token)
 * and hands it here. It is the same small thing: requests pipelined, answers
 * matched by id.
 *
 * AN ERROR KEEPS ITS `code` (and `data`): the fast path (`#lib/core/connection/fast-path.js`)
 * steps aside on a `-32601`, viem decodes a revert from `data`, and a node's own
 * refusal (`-32002` "no world is open") is told apart from a broken socket by it.
 */
export type JsonRpcSocket = EIP1193ProviderLike & {
	/** Close the socket; every request still waiting is rejected. */
	close(): void;
	/** Resolves once the socket is closed, whoever closed it. */
	readonly closed: Promise<void>;
};

/** An error a JSON-RPC node answered, with its code and data. */
export class JsonRpcError extends Error {
	readonly code: number;
	readonly data: unknown;
	constructor(error: {code: number; message: string; data?: unknown}) {
		super(error.message);
		this.name = 'JsonRpcError';
		this.code = error.code;
		this.data = error.data;
	}
}

/** What this needs of a WebSocket. A parameter so a test or a runtime can bring its own. */
export type WebSocketLike = {
	send(data: string): void;
	close(): void;
	onopen: ((event: unknown) => void) | null;
	onmessage: ((event: {data: unknown}) => void) | null;
	onerror: ((event: unknown) => void) | null;
	onclose: ((event: unknown) => void) | null;
};

export type ConnectJsonRpcOptions = {
	/** Defaults to the global `WebSocket`. */
	WebSocket?: new (url: string) => WebSocketLike;
};

/** The URL with any `token` query value hidden, for an error message. */
function shown(url: string): string {
	return url.replace(/([?&]token=)[^&]*/, '$1...');
}

/**
 * Open `url` and resolve with the socket once it is open; reject if it cannot
 * be opened.
 */
export function connectJsonRpc(
	url: string,
	options: ConnectJsonRpcOptions = {},
): Promise<JsonRpcSocket> {
	const Socket =
		options.WebSocket ??
		(globalThis as {WebSocket?: new (url: string) => WebSocketLike}).WebSocket;
	if (!Socket) {
		return Promise.reject(new Error('no WebSocket in this environment'));
	}
	return new Promise((resolve, reject) => {
		const ws = new Socket(url);
		const pending = new Map<
			number,
			{resolve: (value: unknown) => void; reject: (error: unknown) => void}
		>();
		let nextId = 1;
		let opened = false;
		let closedError: Error | undefined;
		let markClosed: () => void = () => {};
		const closed = new Promise<void>((done) => {
			markClosed = done;
		});

		function answer(message: unknown): void {
			if (!message || typeof message !== 'object') return;
			const {id, result, error} = message as {
				id?: unknown;
				result?: unknown;
				error?: {code: number; message: string; data?: unknown};
			};
			if (typeof id !== 'number') return;
			const waiting = pending.get(id);
			if (!waiting) return;
			pending.delete(id);
			if (error) waiting.reject(new JsonRpcError(error));
			else waiting.resolve(result);
		}

		ws.onmessage = (event) => {
			let parsed: unknown;
			try {
				parsed = JSON.parse(String(event.data));
			} catch {
				return;
			}
			for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
				answer(message);
			}
		};
		ws.onclose = () => {
			closedError ??= new Error(`the JSON-RPC socket ${shown(url)} closed`);
			for (const waiting of pending.values()) waiting.reject(closedError);
			pending.clear();
			markClosed();
			if (!opened) reject(new Error(`cannot open ${shown(url)}`));
		};
		ws.onerror = () => {
			if (!opened) reject(new Error(`cannot open ${shown(url)}`));
		};
		ws.onopen = () => {
			opened = true;
			resolve({
				request({method, params}) {
					if (closedError) return Promise.reject(closedError);
					const id = nextId++;
					return new Promise((resolveRequest, rejectRequest) => {
						pending.set(id, {resolve: resolveRequest, reject: rejectRequest});
						try {
							ws.send(
								JSON.stringify({
									jsonrpc: '2.0',
									id,
									method,
									params: params ?? [],
								}),
							);
						} catch (error) {
							pending.delete(id);
							rejectRequest(error);
						}
					});
				},
				close() {
					closedError ??= new Error(
						`the JSON-RPC socket ${shown(url)} was closed`,
					);
					ws.close();
				},
				closed,
			});
		};
	});
}
