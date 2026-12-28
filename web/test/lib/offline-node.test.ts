import 'fake-indexeddb/auto';
import {fileURLToPath} from 'node:url';
import {afterEach, describe, it, expect, vi} from 'vitest';
import {build} from 'vite';
import {createWalletClient, custom, parseEther} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {createIndexedDBPersistence} from 'webevm';
import {startEmbeddedNode} from '#lib/embedded/node.js';
import {offlineWorldNode, type WorkerLike} from '#lib/offline-node.js';
import {exposeOfflineNode} from '#lib/offline-node-host.js';
import {solidityDebuggerDefine} from '../../vite.solidity-debugger.js';

// No `.svelte.` infix: the `server` project, in node, which has no `Worker`.
//
// THE FAKE WORKER IS A `MessageChannel`: one port is what the page holds, the
// other has the real Worker-side api exposed on it. So every option crosses a
// real structured clone, exactly as it does into a Worker (a persistence
// adapter passed from the page would fail here as it fails there), and the
// node behind it is a real webevm node.

const KEY =
	'0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;
const ACCOUNT = privateKeyToAccount(KEY);

function fakeWorker(log: string[]): {
	worker: () => WorkerLike;
	made: () => number;
} {
	let made = 0;
	return {
		made: () => made,
		worker: () => {
			made++;
			const {port1, port2} = new MessageChannel();
			exposeOfflineNode(port2 as never);
			return {
				postMessage: (message: unknown, transfer?: Transferable[]) =>
					port1.postMessage(message, (transfer ?? []) as never),
				addEventListener: port1.addEventListener.bind(port1) as never,
				removeEventListener: port1.removeEventListener.bind(port1) as never,
				start: () => port1.start(),
				terminate: () => {
					log.push('terminate');
					port1.close();
					port2.close();
				},
			};
		},
	};
}

async function blockNumber(provider: {
	request: (args: {method: string}) => Promise<unknown>;
}) {
	return BigInt(
		(await provider.request({method: 'eth_blockNumber'})) as string,
	);
}

describe("the offline world's node", () => {
	it('is the main-thread node outside a browser, persisted on this thread', async () => {
		expect(typeof Worker).toBe('undefined');
		const db = 'offline-node-test:main';
		const choice = offlineWorldNode({db});
		expect(choice.where).toBe('main-thread');
		const node = await startEmbeddedNode({
			chainId: 31337,
			createNode: choice.createNode,
		});
		await node.provider.request({method: 'evm_mine'});
		await node.dispose();
		await choice.released();

		// Persisted where this thread keeps it (webevm imported on first use).
		const again = offlineWorldNode({db});
		const restored = await startEmbeddedNode({
			chainId: 31337,
			createNode: again.createNode,
		});
		expect(await blockNumber(restored.provider)).toBe(1n);
		await restored.dispose();

		// And forgotten by its choice.
		await again.forget();
		const fresh = await startEmbeddedNode({
			chainId: 31337,
			createNode: offlineWorldNode({db}).createNode,
		});
		expect(await blockNumber(fresh.provider)).toBe(0n);
		await fresh.dispose();
	});

	it('is Worker-hosted when a Worker is given, with its persistence built in the Worker', async () => {
		const log: string[] = [];
		const fake = fakeWorker(log);
		const db = 'offline-node-test:restore';
		const choice = offlineWorldNode({db, worker: fake.worker});
		expect(choice.where).toBe('worker');

		const node = await startEmbeddedNode({
			chainId: 31337,
			initialBalances: {[ACCOUNT.address]: parseEther('10')},
			createNode: choice.createNode,
		});
		expect(fake.made()).toBe(1);
		const wallet = createWalletClient({
			account: ACCOUNT,
			chain: {
				id: 31337,
				name: 'test',
				nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
				rpcUrls: {default: {http: []}},
			},
			transport: custom(node.provider as never),
		});
		await wallet.sendTransaction({
			to: '0x00000000000000000000000000000000000c0ffe',
			value: parseEther('1'),
		});
		const head = await blockNumber(node.provider);
		expect(head).toBe(1n);
		await node.dispose();
		await choice.released();

		// A RELOAD: a new Worker, the same database, the same chain.
		const again = offlineWorldNode({db, worker: fake.worker});
		const restored = await startEmbeddedNode({
			chainId: 31337,
			createNode: again.createNode,
		});
		expect(await blockNumber(restored.provider)).toBe(head);
		await restored.dispose();
		await again.released();
	});

	it('terminates the Worker only after the save barrier has settled', async () => {
		const log: string[] = [];
		const fake = fakeWorker(log);
		const choice = offlineWorldNode({
			db: 'offline-node-test:barrier',
			worker: fake.worker,
		});
		const node = await startEmbeddedNode({
			chainId: 31337,
			createNode: choice.createNode,
		});

		// What `letGoOfWorld` does: dispose, THEN one more request as the
		// "everything is saved" barrier.
		await node.dispose();
		log.push('disposed');
		expect(log).toEqual(['disposed']);
		await node.provider.request({method: 'eth_blockNumber'});
		log.push('barrier settled');
		await choice.released();
		expect(log).toEqual(['disposed', 'barrier settled', 'terminate']);

		// And a request after that is refused rather than left hanging.
		await expect(
			node.provider.request({method: 'eth_blockNumber'}),
		).rejects.toThrow(/disposed/);
	});

	it('terminates the Worker on dispose even when nobody sends a barrier', async () => {
		const log: string[] = [];
		const choice = offlineWorldNode({
			db: 'offline-node-test:no-barrier',
			worker: fakeWorker(log).worker,
		});
		const node = await startEmbeddedNode({
			chainId: 31337,
			createNode: choice.createNode,
		});
		await node.dispose();
		await choice.released();
		expect(log).toEqual(['terminate']);
	});

	it('rejects a saved chain webevm refuses with its own message, and leaves no Worker', async () => {
		const db = 'offline-node-test:refused-chain';
		const first = offlineWorldNode({db, worker: fakeWorker([]).worker});
		const node = await startEmbeddedNode({
			chainId: 31337,
			createNode: first.createNode,
		});
		await node.dispose();
		await first.released();

		// A record that does not follow the one before it (two writers, damage).
		const adapter = createIndexedDBPersistence({db});
		const saved = await adapter.loadLog();
		const lastSeq = Math.max(
			saved?.covers ?? 0,
			...(saved?.records ?? []).map((r) => r.seq),
		);
		await adapter.appendLog([
			{
				format: 1,
				seq: lastSeq + 1,
				prev: `0x${'ab'.repeat(32)}`,
				kind: 'cheat',
				method: 'evm_setBalance',
				params: [`0x${'00'.repeat(19)}01`, '0x1'],
			},
		]);

		// The message crosses the Worker intact, which is what the world matches
		// on (`#lib/offline-world.js`), and the Worker is gone all the same.
		const log: string[] = [];
		const again = offlineWorldNode({db, worker: fakeWorker(log).worker});
		await expect(
			startEmbeddedNode({chainId: 31337, createNode: again.createNode}),
		).rejects.toThrow(/refusing to load the saved chain/);
		await again.released();
		expect(log).toEqual(['terminate']);
	});

	it('refuses a persistence adapter from the page, which cannot cross into a Worker', async () => {
		const choice = offlineWorldNode({
			db: 'offline-node-test:refused',
			worker: fakeWorker([]).worker,
		});
		await expect(
			startEmbeddedNode({
				chainId: 31337,
				createNode: choice.createNode,
				persistence: {load: async () => null, save: async () => {}},
			}),
		).rejects.toThrow(/persistence/);
	});
});

describe('the traces of the offline world, in a build', () => {
	afterEach(() => vi.unstubAllEnvs());

	// The Debug button of a build made with it asks this node for a trace, and
	// any other build must not carry the engine that answers.
	it.each([
		['true', true],
		['', false],
	])('SOLIDITY_DEBUGGER=%j has them: %j', async (asked, has) => {
		vi.stubEnv('NODE_ENV', 'production');
		const built = await build({
			mode: 'production',
			define: solidityDebuggerDefine({SOLIDITY_DEBUGGER: asked}),
			configFile: false,
			logLevel: 'silent',
			build: {
				write: false,
				rollupOptions: {
					input: fileURLToPath(
						new URL('../../src/lib/offline-node-host.ts', import.meta.url),
					),
					preserveEntrySignatures: 'strict',
				},
			},
		});
		const {output} = [built].flat()[0] as {output: {fileName: string}[]};
		const engine = output.filter(({fileName}) =>
			/evm2.*\.wasm$/.test(fileName),
		);
		expect(engine.length > 0).toBe(has);
	});
});
