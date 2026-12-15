import {createServer, type IncomingMessage} from 'node:http';
import type {Duplex} from 'node:stream';
import {createHash} from 'node:crypto';
import type {AddressInfo} from 'node:net';
import {createNode, type SlimNode} from 'webevm';
import {EMBEDDED_HARDFORK} from '#lib/embedded/node.js';

/**
 * A STUB OF A NATIVE NODE OVER A REAL WEBSOCKET, for the tests of the world on a
 * node outside the tab: what pagurus' `evm_chain` module answers, with a
 * webevm node behind it per world instead of revm and SQLite.
 *
 * As that module does: one socket's requests are answered in order (so a wake
 * poll needs a socket of its own), `evmnode_openWorld` opens or reopens a world
 * by name (a world outlives its sockets, as its database does),
 * `evmnode_closeWorld` closes it, `evmnode_deleteWorld` forgets it, and
 * `evmnode_waitForHead [known, timeoutMs]` answers once a block above `known`
 * exists. `worlds: false` is a node with no worlds and no wake (anvil, say):
 * those methods answer `-32601` and it serves one chain.
 *
 * The WebSocket is the bare RFC 6455 a JSON-RPC needs: the handshake, text
 * frames (masked from the client, unmasked back), ping and close.
 */
export type StubNode = {
	url: string;
	/** Every request any socket sent, in order: `method` only. */
	methods: string[];
	/** The world currently open, if any. */
	open(): string | undefined;
	/** The worlds the node keeps, by name. */
	worlds(): string[];
	/** The node of a world, to mine a block the tab did not (another client). */
	node(world: string): SlimNode | undefined;
	/** Open sockets right now. */
	sockets(): number;
	/** Drop every socket whose last request was a wake poll (the wake lost). */
	dropWakes(): void;
	close(): Promise<void>;
};

type Rpc = {id?: unknown; method?: string; params?: unknown[]};

export async function startStubNode(
	options: {worlds?: boolean; chainId?: number; brokenWake?: boolean} = {},
): Promise<StubNode> {
	const managed = options.worlds !== false;
	const worlds = new Map<string, SlimNode>();
	let current: string | undefined;
	let single: SlimNode | undefined;
	const methods: string[] = [];
	const sockets = new Set<Duplex>();
	const waiting = new Set<Duplex>();

	async function chain(): Promise<SlimNode> {
		if (!managed) {
			single ??= await createNode({
				chainId: options.chainId ?? 31337,
				hardfork: EMBEDDED_HARDFORK,
				miningConfig: {type: 'auto'},
				stateHistory: {blocks: 64},
			});
			return single;
		}
		const node = current !== undefined ? worlds.get(current) : undefined;
		if (!node) {
			throw {code: -32002, message: 'no world is open (evmnode_openWorld)'};
		}
		return node;
	}

	async function head(node: SlimNode): Promise<bigint> {
		return BigInt((await node.request({method: 'eth_blockNumber'})) as string);
	}

	async function dispatch(req: Rpc): Promise<unknown> {
		const method = req.method ?? '';
		const params = req.params ?? [];
		if (method.startsWith('evmnode_') && !managed) {
			throw {code: -32601, message: `method ${method} not found`};
		}
		switch (method) {
			case 'evmnode_openWorld': {
				const o = (params[0] ?? {}) as {
					name: string;
					chainId: string;
					alloc?: Record<string, string>;
					history?: string;
					blockGasLimit?: string;
				};
				const existed = worlds.has(o.name);
				if (!existed) {
					worlds.set(
						o.name,
						await createNode({
							chainId: Number(BigInt(o.chainId)),
							hardfork: EMBEDDED_HARDFORK,
							miningConfig: {type: 'auto'},
							stateHistory: {blocks: Number(BigInt(o.history ?? '0x40'))},
							initialBalances: Object.fromEntries(
								Object.entries(o.alloc ?? {}).map(([a, b]) => [a, BigInt(b)]),
							),
							...(o.blockGasLimit
								? {blockGasLimit: BigInt(o.blockGasLimit)}
								: {}),
						}),
					);
				}
				current = o.name;
				return {name: o.name, existed};
			}
			case 'evmnode_closeWorld':
				current = undefined;
				return true;
			case 'evmnode_deleteWorld': {
				const name = params[0] as string;
				if (current === name) current = undefined;
				await worlds.get(name)?.dispose();
				worlds.delete(name);
				return true;
			}
			case 'evmnode_waitForHead': {
				if (options.brokenWake) throw {code: -32000, message: 'wake broken'};
				const node = await chain();
				const known = BigInt(params[0] as string);
				const timeout = Number(params[1] ?? 1000);
				const now = await head(node);
				if (now > known || timeout === 0) return `0x${now.toString(16)}`;
				return await new Promise((resolve) => {
					const stop = node.onNewHead((h) => {
						if (BigInt(h.number) <= known) return;
						clearTimeout(timer);
						stop();
						resolve(`0x${h.number.toString(16)}`);
					});
					const timer = setTimeout(async () => {
						stop();
						resolve(`0x${(await head(node)).toString(16)}`);
					}, timeout);
				});
			}
			default:
				return (await chain()).request({
					method,
					params,
				} as Parameters<SlimNode['request']>[0]);
		}
	}

	async function answer(req: Rpc): Promise<unknown> {
		methods.push(req.method ?? '');
		try {
			return {jsonrpc: '2.0', id: req.id, result: await dispatch(req)};
		} catch (error) {
			const e = error as {code?: number; message?: string; data?: unknown};
			return {
				jsonrpc: '2.0',
				id: req.id,
				error: {
					code: typeof e.code === 'number' ? e.code : -32603,
					message: e.message ?? String(error),
					...(e.data !== undefined ? {data: e.data} : {}),
				},
			};
		}
	}

	function frame(opcode: number, payload: Buffer): Buffer {
		const n = payload.length;
		const header =
			n < 126
				? Buffer.from([0x80 | opcode, n])
				: n < 65536
					? Buffer.from([0x80 | opcode, 126, n >> 8, n & 0xff])
					: (() => {
							const b = Buffer.alloc(10);
							b[0] = 0x80 | opcode;
							b[1] = 127;
							b.writeBigUInt64BE(BigInt(n), 2);
							return b;
						})();
		return Buffer.concat([header, payload]);
	}

	function serve(socket: Duplex): void {
		sockets.add(socket);
		let buffer = Buffer.alloc(0);
		let queue: Promise<void> = Promise.resolve();
		socket.on('close', () => sockets.delete(socket));
		socket.on('error', () => sockets.delete(socket));
		socket.on('data', (chunk: Buffer) => {
			buffer = Buffer.concat([buffer, chunk]);
			for (;;) {
				if (buffer.length < 2) return;
				const opcode = buffer[0] & 0x0f;
				const masked = (buffer[1] & 0x80) !== 0;
				let len = buffer[1] & 0x7f;
				let at = 2;
				if (len === 126) {
					if (buffer.length < 4) return;
					len = buffer.readUInt16BE(2);
					at = 4;
				} else if (len === 127) {
					if (buffer.length < 10) return;
					len = Number(buffer.readBigUInt64BE(2));
					at = 10;
				}
				const maskAt = at;
				if (masked) at += 4;
				if (buffer.length < at + len) return;
				const payload = Buffer.from(buffer.subarray(at, at + len));
				if (masked) {
					for (let i = 0; i < payload.length; i++) {
						payload[i] ^= buffer[maskAt + (i % 4)];
					}
				}
				buffer = buffer.subarray(at + len);
				if (opcode === 0x8) {
					socket.end(frame(0x8, Buffer.alloc(0)));
					return;
				}
				if (opcode === 0x9) {
					socket.write(frame(0xa, payload));
					continue;
				}
				if (opcode !== 0x1) continue;
				const text = payload.toString('utf8');
				if (text.includes('"evmnode_waitForHead"')) waiting.add(socket);
				// IN ORDER, one socket's requests after another's, as the module does.
				queue = queue.then(async () => {
					const parsed = JSON.parse(text) as Rpc | Rpc[];
					const out = Array.isArray(parsed)
						? await Promise.all(parsed.map(answer))
						: await answer(parsed);
					if (!socket.destroyed) {
						socket.write(frame(0x1, Buffer.from(JSON.stringify(out))));
					}
				});
			}
		});
	}

	const server = createServer((_, res) => {
		res.statusCode = 426;
		res.end();
	});
	server.on('upgrade', (req: IncomingMessage, socket: Duplex) => {
		const key = req.headers['sec-websocket-key'];
		if (typeof key !== 'string') {
			socket.destroy();
			return;
		}
		const accept = createHash('sha1')
			.update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
			.digest('base64');
		socket.write(
			'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
				`Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
		);
		serve(socket);
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const {port} = server.address() as AddressInfo;

	return {
		url: `ws://127.0.0.1:${port}/ws`,
		methods,
		open: () => current,
		worlds: () => [...worlds.keys()],
		node: (world) => worlds.get(world),
		sockets: () => sockets.size,
		dropWakes() {
			for (const socket of waiting) socket.destroy();
			waiting.clear();
		},
		async close() {
			for (const socket of sockets) socket.destroy();
			await new Promise<void>((resolve) => server.close(() => resolve()));
			for (const node of worlds.values()) await node.dispose();
			await single?.dispose();
		},
	};
}
