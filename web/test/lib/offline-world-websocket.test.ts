import 'fake-indexeddb/auto';
import {describe, it, expect, afterEach} from 'vitest';
import {privateKeyToAccount} from 'viem/accounts';
import type {EmbeddedWorld} from '#lib/embedded/index.js';
import {letGoOfWorld} from '#lib/embedded/claim.js';
import {
	openOfflineWorld,
	type OfflineWorldDeployment,
} from '#lib/offline-world.js';
import {worldNameOf} from '#lib/offline-node.js';
import {mintChainId} from '#lib/embedded/chain-id.js';
import {tabHeads} from '#lib/indexer/heads.js';
import * as appWorld from '#app-specific/test-world';
import {
	config,
	extensions,
	APP_SCRIPTS,
	APP_CONTRACT,
} from '#app-specific/test-world';
import {startStubNode, type StubNode} from './embedded/websocket-stub-node';

// THE OFFLINE WORLD ON A NODE OUTSIDE THE TAB: the same opener a browser runs,
// its chain on a stub native node over a real WebSocket
// (`./embedded/websocket-stub-node.ts`) rather than webevm in the tab. Deploys
// through `#app-specific/test-world`, as `offline-world.test.ts` does, so a descendant that
// replaces its contracts inherits this file unchanged.

const DEPLOYER =
	'0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;
const ADMIN =
	'0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as const;
const ACCOUNTS: Record<string, `0x${string}`> = (
	appWorld as {APP_ACCOUNTS?: Record<string, `0x${string}`>}
).APP_ACCOUNTS ?? {deployer: DEPLOYER, admin: ADMIN};
const DEPLOYMENT: OfflineWorldDeployment = {
	rocketh: {config, extensions},
	scripts: APP_SCRIPTS,
	accounts: ACCOUNTS,
	initialBalances: Object.fromEntries(
		Object.values(ACCOUNTS).map((key) => [
			privateKeyToAccount(key).address,
			10n ** 24n,
		]),
	),
};

function memoryStorage() {
	const items = new Map<string, string>();
	return {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		items,
	};
}

const stubs: StubNode[] = [];
const opened: EmbeddedWorld[] = [];
afterEach(async () => {
	for (const world of opened.splice(0)) await world.dispose().catch(() => {});
	for (const stub of stubs.splice(0)) await stub.close();
});

async function open(
	stub: StubNode,
	storage: ReturnType<typeof memoryStorage>,
	steps?: string[],
) {
	const world = await openOfflineWorld({
		chainIdKey: 'offline-world-websocket-test',
		storage,
		deployment: DEPLOYMENT,
		node: {webSocket: {url: stub.url}},
		onStep: (what) => steps?.push(what),
	});
	opened.push(world);
	return world;
}

async function letGo(world: EmbeddedWorld) {
	opened.splice(opened.indexOf(world), 1);
	await letGoOfWorld(Promise.resolve({step: 'Ready', world}));
}

async function blockHash(world: EmbeddedWorld, number: bigint) {
	const block = (await world.provider.request({
		method: 'eth_getBlockByNumber',
		params: [`0x${number.toString(16)}`, false],
	} as never)) as {hash: string} | null;
	return block?.hash;
}

async function blockNumber(world: EmbeddedWorld) {
	return BigInt(
		(await world.provider.request({method: 'eth_blockNumber'})) as string,
	);
}

describe('openOfflineWorld on a WebSocket node', () => {
	it('deploys and plays on the node, under the chain\u2019s database name, and wakes the indexer on its heads', async () => {
		const stub = await startStubNode();
		stubs.push(stub);
		const steps: string[] = [];
		let heads = 0;
		const storage = memoryStorage();
		const world = await open(stub, storage, steps);
		const stop = tabHeads.of(world.chainId)(() => heads++);
		try {
			expect(steps[0]).toBe('opening the world on its node');
			expect(stub.open()).toBe(
				worldNameOf(`offline-world-chain:${world.chainId}`),
			);
			const address = world.deployments.get().contracts[APP_CONTRACT].address;
			expect(
				await world.provider.request({
					method: 'eth_getCode',
					params: [address, 'latest'],
				}),
			).not.toBe('0x');
			// The deploy's transactions went to the node, as sync sends.
			expect(stub.methods).toContain('eth_sendRawTransactionSync');

			// A block on it wakes this tab's indexer, as a block in the tab does.
			await world.provider.request({method: 'evm_mine'});
			const end = Date.now() + 2000;
			while (heads === 0 && Date.now() < end) {
				await new Promise((r) => setTimeout(r, 5));
			}
			expect(heads).toBeGreaterThan(0);
		} finally {
			stop();
		}
	});

	it('restores the world on a reload, from the node, on the same chain', async () => {
		const stub = await startStubNode();
		stubs.push(stub);
		const storage = memoryStorage();
		const first = await open(stub, storage);
		const head = await blockNumber(first);
		expect(head).toBeGreaterThan(0n);
		const headHash = await blockHash(first, head);
		await letGo(first);
		expect(stub.open()).toBeUndefined();

		const before = stub.methods.length;
		const again = await open(stub, storage);
		expect(again.chainId).toBe(first.chainId);
		expect(again.deployments.get().contracts[APP_CONTRACT].address).toBe(
			first.deployments.get().contracts[APP_CONTRACT].address,
		);
		// The same chain, from the node: the block the first open ended on is
		// still there. Not the height itself, since a deploy script may send on
		// every run by design (stratagems' generator update), as
		// `offline-world.test.ts` says.
		expect(await blockNumber(again)).toBeGreaterThanOrEqual(head);
		expect(await blockHash(again, head)).toBe(headHash);
		// Reopened by name, never rebuilt: the restore probe and the world, per open.
		expect(stub.methods.filter((m) => m === 'evmnode_openWorld').length).toBe(
			4,
		);
		// (A first open forgets the empty world its probe made; a reload does not.)
		expect(stub.methods.slice(before)).not.toContain('evmnode_deleteWorld');
	});

	it('forgets a world that never mined on the node, then builds it again', async () => {
		const stub = await startStubNode();
		stubs.push(stub);
		const storage = memoryStorage();
		const chainId = mintChainId();
		storage.setItem('offline-world-websocket-test', String(chainId));
		const name = worldNameOf(`offline-world-chain:${chainId}`);
		// A first boot whose deploy failed: a genesis, nothing else.
		const socket = await import('#lib/embedded/json-rpc-websocket.js').then(
			(m) => m.connectJsonRpc(stub.url),
		);
		await socket.request({
			method: 'evmnode_openWorld',
			params: [{name, chainId: `0x${chainId.toString(16)}`, alloc: {}}],
		});
		await socket.request({method: 'evmnode_closeWorld'});
		socket.close();

		const world = await open(stub, storage);
		expect(world.chainId).toBe(chainId);
		expect(stub.methods).toContain('evmnode_deleteWorld');
		expect(await blockNumber(world)).toBeGreaterThan(0n);
	});
});
