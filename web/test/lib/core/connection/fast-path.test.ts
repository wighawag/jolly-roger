import {describe, it, expect} from 'vitest';
import {
	createPublicClient,
	createWalletClient,
	custom,
	keccak256,
	numberToHex,
	parseTransaction,
	recoverTransactionAddress,
	type Chain,
	type Hex,
	type TransactionSerialized,
} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {createTrackedWalletClient} from '@etherkit/viem-tx-tracker';
import {createFastPathProvider} from '../../../../src/lib/core/connection/fast-path';

// Well-known dev keys (hardhat/anvil accounts 0 and 1); fine for tests.
const KEY_A =
	'0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;
const KEY_B =
	'0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as const;
const TARGET = '0x00000000000000000000000000000000000000aa' as const;

const chain: Chain = {
	id: 31337,
	name: 'stub',
	nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
	rpcUrls: {default: {http: ['http://stub.invalid']}},
};

/**
 * A chain that automines, the shape webevm and a native world node have: a raw
 * transaction is mined in the request that carries it, and the sync variant
 * answers its receipt. Every request it is asked is logged, so a test counts
 * what reached the chain.
 */
function stubChain(options: {sync?: boolean} = {}) {
	const {sync = true} = options;
	const log: string[] = [];
	const nonces = new Map<string, number>();
	const receipts = new Map<string, Record<string, unknown>>();
	const transactions = new Map<string, Record<string, unknown>>();
	let head = 0;

	async function mine(raw: Hex) {
		const from = (
			await recoverTransactionAddress({
				serializedTransaction: raw as TransactionSerialized,
			})
		).toLowerCase();
		const tx = parseTransaction(raw as TransactionSerialized);
		const expected = nonces.get(from) ?? 0;
		if (tx.nonce !== expected) {
			throw Object.assign(
				new Error(`nonce ${tx.nonce}, expected ${expected}`),
				{
					code: -32000,
				},
			);
		}
		nonces.set(from, expected + 1);
		head++;
		const hash = keccak256(raw);
		const receipt = {
			transactionHash: hash,
			transactionIndex: '0x0',
			blockHash: numberToHex(head, {size: 32}),
			blockNumber: numberToHex(head),
			from,
			to: tx.to ?? null,
			contractAddress: null,
			cumulativeGasUsed: '0x5208',
			gasUsed: '0x5208',
			effectiveGasPrice: '0x3b9aca00',
			status: '0x1',
			type: '0x2',
			logs: [],
			logsBloom: `0x${'0'.repeat(512)}`,
		};
		receipts.set(hash, receipt);
		transactions.set(hash, {
			hash,
			from,
			to: tx.to ?? null,
			nonce: numberToHex(tx.nonce ?? 0),
			gas: numberToHex(tx.gas ?? 0n),
			value: numberToHex(tx.value ?? 0n),
			input: tx.data ?? '0x',
			type: '0x2',
			chainId: numberToHex(chain.id),
			gasPrice: '0x3b9aca00',
			maxFeePerGas: numberToHex(tx.maxFeePerGas ?? 0n),
			maxPriorityFeePerGas: numberToHex(tx.maxPriorityFeePerGas ?? 0n),
			v: '0x0',
			r: tx.r,
			s: tx.s,
			yParity: '0x0',
			blockHash: receipt.blockHash,
			blockNumber: receipt.blockNumber,
			transactionIndex: '0x0',
		});
		return receipt;
	}

	const provider = {
		async request({method, params}: {method: string; params?: unknown}) {
			log.push(method);
			const p = (params ?? []) as unknown[];
			switch (method) {
				case 'eth_chainId':
					return numberToHex(chain.id);
				case 'eth_blockNumber':
					return numberToHex(head);
				case 'eth_getTransactionCount':
					return numberToHex(nonces.get(String(p[0]).toLowerCase()) ?? 0);
				case 'eth_fillTransaction': {
					const request = p[0] as Record<string, string>;
					return {
						raw: '0x',
						tx: {
							from: request.from,
							to: request.to ?? null,
							nonce:
								request.nonce ??
								numberToHex(nonces.get(request.from.toLowerCase()) ?? 0),
							gas: request.gas ?? '0x5208',
							value: request.value ?? '0x0',
							input: request.input ?? request.data ?? '0x',
							type: '0x2',
							chainId: numberToHex(chain.id),
							gasPrice: null,
							maxFeePerGas: '0x77359400',
							maxPriorityFeePerGas: '0x3b9aca00',
						},
					};
				}
				case 'eth_sendRawTransaction':
					return (await mine(p[0] as Hex)).transactionHash;
				case 'eth_sendRawTransactionSync':
					if (!sync) {
						throw Object.assign(new Error('method not found'), {
							code: -32601,
						});
					}
					return mine(p[0] as Hex);
				case 'eth_getTransactionReceipt':
					return receipts.get(String(p[0])) ?? null;
				case 'eth_getTransactionByHash':
					return transactions.get(String(p[0])) ?? null;
				case 'evm_revert':
					return true;
			}
			throw Object.assign(new Error(`${method} not stubbed`), {code: -32601});
		},
	};
	return {provider, log};
}

/** The requests that reached the chain while `run` ran, and its result. */
async function counted<T>(log: string[], run: () => Promise<T>) {
	const before = log.length;
	const result = await run();
	return {result, requests: log.slice(before)};
}

/** A world's own sender: a plain viem wallet client over the provider, as a seat. */
function plainSender(
	provider: {request: (a: never) => Promise<unknown>},
	key: Hex,
) {
	const account = privateKeyToAccount(key);
	const transport = custom(provider as never);
	const wallet = createWalletClient({account, chain, transport});
	const reader = createPublicClient({chain, transport});
	return {
		async send(extra: {gas?: bigint} = {}) {
			const hash = await wallet.sendTransaction({
				to: TARGET,
				value: 1n,
				...extra,
			});
			return reader.waitForTransactionReceipt({hash});
		},
	};
}

describe('the fast path', () => {
	it('a send and its wait cost two requests: the fill and the sync send', async () => {
		const {provider, log} = stubChain();
		const seat = plainSender(createFastPathProvider(provider), KEY_A);
		for (let i = 0; i < 3; i++) {
			const {result, requests} = await counted(log, () => seat.send());
			expect(result.status).toBe('success');
			expect(requests).toEqual([
				'eth_fillTransaction',
				'eth_sendRawTransactionSync',
			]);
		}
	});

	it('a send that carries its gas is filled locally: one request', async () => {
		const {provider, log} = stubChain();
		const seat = plainSender(createFastPathProvider(provider), KEY_A);
		// The first fill goes to the chain, which is how the fees are learned.
		await seat.send();
		for (let i = 0; i < 3; i++) {
			const {result, requests} = await counted(log, () =>
				seat.send({gas: 100_000n}),
			);
			expect(result.status).toBe('success');
			expect(requests).toEqual(['eth_sendRawTransactionSync']);
		}
	});

	it("the executor's tracked client: two requests once its sender's nonce is known", async () => {
		const {provider, log} = stubChain();
		const fast = createFastPathProvider(provider);
		const account = privateKeyToAccount(KEY_B);
		const transport = custom(fast as never);
		const reader = createPublicClient({chain, transport});
		const tracked = createTrackedWalletClient({populateMetadata: false}).using(
			createWalletClient({account, chain, transport}),
			reader,
		);
		const known: {hash: Hex; nonce: number}[] = [];
		tracked.on('transaction:known', (tx: {hash: Hex; nonce: number}) => {
			known.push({hash: tx.hash, nonce: tx.nonce});
		});

		async function send(extra: {gas?: bigint} = {}) {
			const hash = await tracked.sendTransaction({
				to: TARGET,
				value: 1n,
				...extra,
			} as never);
			return reader.waitForTransactionReceipt({hash});
		}

		// The first send reads the sender's nonce once (the tracker asks for it).
		const first = await counted(log, () => send());
		expect(first.requests).toEqual([
			'eth_getTransactionCount',
			'eth_fillTransaction',
			'eth_sendRawTransactionSync',
		]);
		for (let i = 0; i < 2; i++) {
			const {result, requests} = await counted(log, () => send());
			expect(result.status).toBe('success');
			expect(requests).toEqual([
				'eth_fillTransaction',
				'eth_sendRawTransactionSync',
			]);
		}
		const withGas = await counted(log, () => send({gas: 100_000n}));
		expect(withGas.requests).toEqual(['eth_sendRawTransactionSync']);

		// What the balance check hands a caller (reserve.ts's withdraw): gas AND
		// fees, so with the tracker's nonce there is nothing left to fill.
		const checked = await counted(log, async () => {
			const hash = await tracked.sendTransaction({
				to: TARGET,
				value: 1n,
				gas: 100_000n,
				maxFeePerGas: 2_000_000_000n,
				maxPriorityFeePerGas: 1_000_000_000n,
			} as never);
			return reader.waitForTransactionReceipt({hash});
		});
		expect(checked.requests).toEqual(['eth_sendRawTransactionSync']);

		// The tracker's own `eth_getTransaction` was answered from the kept
		// receipt, with the values the chain mined.
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(known.map((tx) => tx.nonce)).toEqual([0, 1, 2, 3, 4]);
		expect(log.filter((m) => m === 'eth_getTransactionByHash')).toEqual([]);
	});

	it('a send that carries its gas and fees is filled locally from its second (the first learns the nonce)', async () => {
		const {provider, log} = stubChain();
		const fast = createFastPathProvider(provider, {chainId: chain.id});
		const account = privateKeyToAccount(KEY_A);
		const transport = custom(fast as never);
		const wallet = createWalletClient({account, chain, transport});
		const reader = createPublicClient({chain, transport});
		async function send() {
			const hash = await wallet.sendTransaction({
				to: TARGET,
				value: 1n,
				gas: 100_000n,
				maxFeePerGas: 2_000_000_000n,
				maxPriorityFeePerGas: 1_000_000_000n,
			});
			return reader.waitForTransactionReceipt({hash});
		}
		// The nonce is read once, the first time.
		const first = await counted(log, send);
		expect(first.requests).toEqual([
			'eth_fillTransaction',
			'eth_sendRawTransactionSync',
		]);
		const second = await counted(log, send);
		expect(second.result.status).toBe('success');
		expect(second.requests).toEqual(['eth_sendRawTransactionSync']);
	});

	it('the remote path: an unwrapped provider is unchanged (three requests)', async () => {
		const {provider, log} = stubChain();
		const seat = plainSender(provider, KEY_A);
		const {requests} = await counted(log, () => seat.send());
		expect(requests).toEqual([
			'eth_fillTransaction',
			'eth_sendRawTransaction',
			'eth_getTransactionReceipt',
		]);
	});

	it('a chain without the sync method is sent the plain request from then on', async () => {
		const {provider, log} = stubChain({sync: false});
		const seat = plainSender(createFastPathProvider(provider), KEY_A);
		const first = await counted(log, () => seat.send());
		expect(first.result.status).toBe('success');
		expect(first.requests).toEqual([
			'eth_fillTransaction',
			'eth_sendRawTransactionSync',
			'eth_sendRawTransaction',
			'eth_getTransactionReceipt',
		]);
		const second = await counted(log, () => seat.send());
		expect(second.requests).toEqual([
			'eth_fillTransaction',
			'eth_sendRawTransaction',
			'eth_getTransactionReceipt',
		]);
	});

	it('a tracked sender over a chain without the sync method keeps sending', async () => {
		// The wrapper steps aside once the chain refuses the method: a plain send
		// answers no receipt, so a nonce it kept answering would go stale.
		const {provider, log} = stubChain({sync: false});
		const fast = createFastPathProvider(provider);
		const account = privateKeyToAccount(KEY_B);
		const transport = custom(fast as never);
		const reader = createPublicClient({chain, transport});
		const tracked = createTrackedWalletClient({populateMetadata: false}).using(
			createWalletClient({account, chain, transport}),
			reader,
		);
		for (let i = 0; i < 4; i++) {
			const hash = await tracked.sendTransaction({
				to: TARGET,
				value: 1n,
			} as never);
			const receipt = await reader.waitForTransactionReceipt({hash});
			expect(receipt.status).toBe('success');
		}
		const {requests} = await counted(log, async () => {
			const hash = await tracked.sendTransaction({
				to: TARGET,
				value: 1n,
			} as never);
			return reader.waitForTransactionReceipt({hash});
		});
		// Every request goes to the chain, as unwrapped (the tracker's own
		// `eth_getTransaction` after the send included, whenever it lands).
		expect(
			requests.filter((method) => method !== 'eth_getTransactionByHash'),
		).toEqual([
			'eth_getTransactionCount',
			'eth_fillTransaction',
			'eth_sendRawTransaction',
			'eth_getTransactionReceipt',
		]);
	});

	it("a chain's own harmless methods keep what it tracks; an unknown one forgets", async () => {
		const {provider, log} = stubChain();
		const quiet = {
			async request(args: {method: string; params?: unknown}) {
				if (args.method.startsWith('evmnode_')) return null;
				return provider.request(args);
			},
		};
		const fast = createFastPathProvider(quiet, {
			harmless: ['evmnode_waitForHead'],
		});
		const account = privateKeyToAccount(KEY_A);
		const wallet = createWalletClient({
			account,
			chain,
			transport: custom(fast as never),
		});
		const hash = await wallet.sendTransaction({to: TARGET, value: 1n});
		await fast.request({method: 'evmnode_waitForHead', params: []});
		const kept = await counted(log, () =>
			fast.request({method: 'eth_getTransactionReceipt', params: [hash]}),
		);
		expect(kept.requests).toEqual([]);
		await fast.request({method: 'evmnode_somethingElse', params: []});
		const forgotten = await counted(log, () =>
			fast.request({method: 'eth_getTransactionReceipt', params: [hash]}),
		);
		expect(forgotten.requests).toEqual(['eth_getTransactionReceipt']);
	});

	it('a nonce moved behind its back costs one refused send, then it reads again', async () => {
		const {provider, log} = stubChain();
		const fast = createFastPathProvider(provider);
		const seat = plainSender(fast, KEY_A);
		await seat.send();
		// Another route sends from the same account, unseen.
		const other = plainSender(provider, KEY_A);
		await other.send();
		await expect(seat.send({gas: 100_000n})).rejects.toThrow();
		const {result, requests} = await counted(log, () =>
			seat.send({gas: 100_000n}),
		);
		expect(result.status).toBe('success');
		// The nonce is not known any more, so the fill goes to the chain.
		expect(requests).toEqual([
			'eth_fillTransaction',
			'eth_sendRawTransactionSync',
		]);
	});

	it('a rewind forgets the kept receipts', async () => {
		const {provider, log} = stubChain();
		const fast = createFastPathProvider(provider);
		const account = privateKeyToAccount(KEY_A);
		const wallet = createWalletClient({
			account,
			chain,
			transport: custom(fast as never),
		});
		const hash = await wallet.sendTransaction({to: TARGET, value: 1n});
		await fast.request({method: 'evm_revert', params: ['0x1']});
		const {requests} = await counted(log, () =>
			fast.request({method: 'eth_getTransactionReceipt', params: [hash]}),
		);
		expect(requests).toEqual(['eth_getTransactionReceipt']);
	});
});
