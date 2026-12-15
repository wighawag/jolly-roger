import {describe, it, expect, afterEach} from 'vitest';
import {
	createPublicClient,
	createWalletClient,
	custom,
	parseEther,
	type Chain,
	type Hex,
} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {createNode} from 'webevm';
import {createTrackedWalletClient} from '@etherkit/viem-tx-tracker';
import {startEmbeddedNode, type EmbeddedNode} from '#lib/embedded/node.js';
import {tabHeads} from '#lib/indexer/heads.js';

// No `.svelte.` infix: the `server` project, in node, where webevm's core runs.
//
// THE REQUESTS A SEND COSTS ON THE CHAIN IN THE TAB, counted where they reach
// webevm (the node factory is wrapped, under the provider the app is handed), from
// the send until the caller holds the receipt. Each one is a round trip to the
// node's Worker in the app, 8 to 14 ms on a phone (conquest spike 11, Q6). The
// fast path (`#lib/core/connection/fast-path.js`) is the node's by default.

const CHAIN_ID = 31337;
const KEY_A =
	'0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;
const KEY_B =
	'0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as const;
const RECIPIENT = '0x00000000000000000000000000000000000c0ffe' as const;

const chain: Chain = {
	id: CHAIN_ID,
	name: 'test',
	nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
	rpcUrls: {default: {http: []}},
};

let node: EmbeddedNode | undefined;
afterEach(async () => {
	await node?.dispose();
	node = undefined;
});

/** A node whose every request is logged where it reaches webevm. */
async function countedNode(options: {fastPath?: boolean} = {}) {
	const log: string[] = [];
	const started = await startEmbeddedNode({
		chainId: CHAIN_ID,
		initialBalances: {
			[privateKeyToAccount(KEY_A).address]: parseEther('10'),
			[privateKeyToAccount(KEY_B).address]: parseEther('10'),
		},
		...(options.fastPath === undefined ? {} : {fastPath: options.fastPath}),
		createNode: (async (nodeOptions) => {
			const inner = await createNode(nodeOptions);
			return new Proxy(inner, {
				get(target, property, receiver) {
					if (property === 'request') {
						return (args: {method: string}) => {
							log.push(args.method);
							return target.request(args as never);
						};
					}
					const value = Reflect.get(target, property, receiver);
					return typeof value === 'function' ? value.bind(target) : value;
				},
			});
		}) as typeof createNode,
	});
	node = started;
	return {node: started, log};
}

async function counted<T>(log: string[], run: () => Promise<T>) {
	const before = log.length;
	const result = await run();
	return {result, requests: log.slice(before)};
}

/** A world's own sender (template-commit-reveal's seats): a plain viem client. */
function plainSender(target: EmbeddedNode, key: Hex) {
	const transport = custom(target.provider as never);
	const wallet = createWalletClient({
		account: privateKeyToAccount(key),
		chain,
		transport,
	});
	const reader = createPublicClient({chain, transport});
	return async (extra: {gas?: bigint} = {}) => {
		const hash = await wallet.sendTransaction({
			to: RECIPIENT,
			value: 1n,
			...extra,
		});
		return reader.waitForTransactionReceipt({hash});
	};
}

describe('the fast path on the embedded node', () => {
	it("a seat's send and its wait: two requests, one when it gives its gas", async () => {
		const {node, log} = await countedNode();
		const send = plainSender(node, KEY_A);
		for (let i = 0; i < 2; i++) {
			const {result, requests} = await counted(log, () => send());
			expect(result.status).toBe('success');
			expect(requests).toEqual([
				'eth_fillTransaction',
				'eth_sendRawTransactionSync',
			]);
		}
		const withGas = await counted(log, () => send({gas: 21_000n}));
		expect(withGas.result.status).toBe('success');
		expect(withGas.requests).toEqual(['eth_sendRawTransactionSync']);
	});

	it("the executor's tracked client: two requests once its nonce is known", async () => {
		const {node, log} = await countedNode();
		const transport = custom(node.provider as never);
		const reader = createPublicClient({chain, transport});
		const tracked = createTrackedWalletClient({populateMetadata: false}).using(
			createWalletClient({
				account: privateKeyToAccount(KEY_B),
				chain,
				transport,
			}),
			reader,
		);
		const send = async () => {
			const hash = await tracked.sendTransaction({
				to: RECIPIENT,
				value: 1n,
			} as never);
			return reader.waitForTransactionReceipt({hash});
		};
		const first = await counted(log, send);
		expect(first.requests).toEqual([
			'eth_getTransactionCount',
			'eth_fillTransaction',
			'eth_sendRawTransactionSync',
		]);
		const second = await counted(log, send);
		expect(second.result.status).toBe('success');
		expect(second.requests).toEqual([
			'eth_fillTransaction',
			'eth_sendRawTransactionSync',
		]);
		// the tracker's `eth_getTransaction` after each send never reached the node
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(log).not.toContain('eth_getTransactionByHash');
	});

	it('a sync send still announces the head, once per send', async () => {
		const {node} = await countedNode();
		let heads = 0;
		const stop = tabHeads.of(CHAIN_ID)(() => heads++);
		try {
			const send = plainSender(node, KEY_A);
			await send();
			await send({gas: 21_000n});
			expect(heads).toBe(2);
		} finally {
			stop();
		}
	});

	it('without it (fastPath: false) a send is three requests', async () => {
		const {node, log} = await countedNode({fastPath: false});
		const send = plainSender(node, KEY_A);
		await send();
		const {requests} = await counted(log, () => send());
		expect(requests).toEqual([
			'eth_fillTransaction',
			'eth_sendRawTransaction',
			'eth_getTransactionReceipt',
		]);
	});
});
