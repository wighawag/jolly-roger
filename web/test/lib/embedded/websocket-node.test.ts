import {describe, it, expect, afterEach} from 'vitest';
import {createWalletClient, custom, parseEther} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {startEmbeddedNode, type EmbeddedNode} from '#lib/embedded/node.js';
import {webSocketNodeFactory} from '#lib/embedded/websocket-node.js';
import {
	connectJsonRpc,
	JsonRpcError,
} from '#lib/embedded/json-rpc-websocket.js';
import {letGoOfWorld} from '#lib/embedded/claim.js';
import {tabHeads} from '#lib/indexer/heads.js';
import {startStubNode, type StubNode} from './websocket-stub-node';

// No `.svelte.` infix: the `server` project, in node, whose global WebSocket
// talks to a stub native node over a real socket (`./websocket-stub-node.ts`).

const KEY =
	'0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;
const ACCOUNT = privateKeyToAccount(KEY);
const CHAIN_ID = 31337;

const stubs: StubNode[] = [];
const nodes: EmbeddedNode[] = [];
afterEach(async () => {
	for (const node of nodes.splice(0)) await node.dispose().catch(() => {});
	for (const stub of stubs.splice(0)) await stub.close();
});

async function stub(options?: Parameters<typeof startStubNode>[0]) {
	const s = await startStubNode(options);
	stubs.push(s);
	return s;
}

async function start(url: string, world = 'test-world') {
	const node = await startEmbeddedNode({
		chainId: CHAIN_ID,
		initialBalances: {[ACCOUNT.address]: parseEther('10')},
		createNode: webSocketNodeFactory({url, world}),
	});
	nodes.push(node);
	return node;
}

function wallet(node: EmbeddedNode) {
	return createWalletClient({
		account: ACCOUNT,
		chain: {
			id: CHAIN_ID,
			name: 'test',
			nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
			rpcUrls: {default: {http: []}},
		},
		transport: custom(node.provider as never),
	});
}

async function blockNumber(node: {
	request: EmbeddedNode['provider']['request'];
}) {
	return BigInt((await node.request({method: 'eth_blockNumber'})) as string);
}

function countHeads(chainId: number) {
	let count = 0;
	const stop = tabHeads.of(chainId)(() => count++);
	return {count: () => count, stop};
}

async function until(check: () => boolean, ms = 2000) {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw new Error('timed out');
		await new Promise((r) => setTimeout(r, 5));
	}
}

describe('a world on a WebSocket node', () => {
	it("opens its world by name with the world's genesis, and plays on it", async () => {
		const s = await stub();
		const node = await start(s.url);
		const open = s.methods.indexOf('evmnode_openWorld');
		expect(open).toBe(0);
		expect(s.open()).toBe('test-world');

		await wallet(node).sendTransaction({
			to: '0x00000000000000000000000000000000000c0ffe',
			value: parseEther('1'),
		});
		expect(await blockNumber(node.provider)).toBe(1n);
		expect(
			await node.provider.request({
				method: 'eth_getBalance',
				params: ['0x00000000000000000000000000000000000c0ffe', 'latest'],
			}),
		).toBe('0xde0b6b3a7640000');
		// The fast path over the socket: the send went out as a sync send.
		expect(s.methods).toContain('eth_sendRawTransactionSync');
		expect(s.methods).not.toContain('eth_getTransactionReceipt');
	});

	it('wakes the indexer from the node\u2019s own heads, once each, the blocks the tab did not mine included', async () => {
		const s = await stub();
		const node = await start(s.url);
		const heads = countHeads(CHAIN_ID);
		try {
			await wallet(node).sendTransaction({
				to: '0x00000000000000000000000000000000000c0ffe',
				value: 1n,
			});
			await until(() => heads.count() === 1);
			// Another client of the node mines: no request of the tab moved it.
			await s.node('test-world')!.request({method: 'evm_mine'});
			await until(() => heads.count() === 2);
			await new Promise((r) => setTimeout(r, 100));
			expect(heads.count()).toBe(2);
			expect(s.methods).toContain('evmnode_waitForHead');
		} finally {
			heads.stop();
		}
	});

	it('announces after its requests again once the node\u2019s wake is lost', async () => {
		const s = await stub();
		const node = await start(s.url);
		expect(node.node.ownHeads).toBe(true);
		const warn = console.warn;
		console.warn = () => {};
		const heads = countHeads(CHAIN_ID);
		try {
			s.dropWakes();
			await until(() => node.node.ownHeads === false);
			// One spare announce as the wake is lost, for a block it may have missed.
			expect(heads.count()).toBe(1);
			await node.provider.request({method: 'evm_mine'});
			expect(heads.count()).toBe(2);
		} finally {
			heads.stop();
			console.warn = warn;
		}
	});

	it('announces after the requests that moved the head on a node with no wake and no worlds', async () => {
		const s = await stub({worlds: false, chainId: CHAIN_ID});
		const node = await start(s.url);
		expect(node.node.ownHeads).toBe(false);
		const heads = countHeads(CHAIN_ID);
		try {
			await node.provider.request({method: 'evm_mine'});
			expect(heads.count()).toBe(1);
		} finally {
			heads.stop();
		}
	});

	it("refuses a node serving another chain than the world's", async () => {
		const s = await stub({worlds: false, chainId: 1337});
		await expect(start(s.url)).rejects.toThrow(/serves chain 1337/);
		await until(() => s.sockets() === 0);
	});

	it('closes a world it opened when a later step fails, and leaves no socket', async () => {
		const s = await stub({brokenWake: true});
		await expect(start(s.url)).rejects.toThrow(/wake broken/);
		expect(s.methods).toContain('evmnode_closeWorld');
		expect(s.open()).toBeUndefined();
		await until(() => s.sockets() === 0);
	});

	it('refuses the owner\u2019s methods to callers, and what a node that persists itself has no use for', async () => {
		const s = await stub();
		const node = await start(s.url);
		await expect(
			node.provider.request({method: 'evmnode_closeWorld'}),
		).rejects.toMatchObject({code: -32601});
		expect(s.open()).toBe('test-world');
		await expect(node.node.dumpState()).rejects.toThrow(/persists every block/);
		await expect(node.node.mine()).rejects.toThrow(/persists every block/);
		await expect(node.node.loadState({} as never)).rejects.toThrow(
			/persists every block/,
		);
	});

	it('has closed its world, behind everything sent before, when letting go returns', async () => {
		const s = await stub();
		const node = await start(s.url);
		nodes.splice(nodes.indexOf(node), 1);
		// A send not yet answered when the world is let go of.
		const sent = node.provider.request({method: 'evm_mine'});
		const world = {provider: node.provider, dispose: () => node.dispose()};
		await letGoOfWorld(Promise.resolve({step: 'Ready', world}));
		await sent;
		// Closed before it returned: a tab taking the world over opens it after.
		expect(s.open()).toBeUndefined();
		expect(s.methods.slice(-3)).toEqual([
			'evm_mine',
			'eth_blockNumber',
			'evmnode_closeWorld',
		]);
		await until(() => s.sockets() === 0);
		// The barrier is the head it was closed at; anything else is refused.
		expect(await blockNumber(node.provider)).toBe(1n);
		await expect(
			node.provider.request({method: 'eth_gasPrice'}),
		).rejects.toThrow(/disposed/);
		// The world outlives its sockets: reopened by name, the same chain.
		expect(s.worlds()).toEqual(['test-world']);
	});
});

describe('the JSON-RPC socket', () => {
	it('keeps the code and data of an error the node answered', async () => {
		const s = await stub();
		const socket = await connectJsonRpc(s.url);
		try {
			const refused = socket.request({method: 'eth_blockNumber'});
			await expect(refused).rejects.toBeInstanceOf(JsonRpcError);
			await expect(refused).rejects.toMatchObject({code: -32002});
		} finally {
			socket.close();
		}
		await socket.closed;
		await expect(socket.request({method: 'eth_chainId'})).rejects.toThrow(
			/closed/,
		);
	});

	it('rejects when the socket cannot be opened', async () => {
		await expect(connectJsonRpc('ws://127.0.0.1:1/ws')).rejects.toThrow(
			/cannot open/,
		);
	});
});
