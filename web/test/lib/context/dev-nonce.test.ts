import {describe, it, expect, vi, afterEach} from 'vitest';
import {get, readable, writable} from 'svelte/store';
import {createPublicClient, createWalletClient, custom} from 'viem';

/**
 * THE TWO SETUPS OF A LOCAL DEV CHAIN, through the real context: which nonce a
 * send carries, and what leaves for a node, when the wallet remembers a nonce
 * from before the node restarted.
 *
 * The wallet-only one is the promise worth holding: an app with no RPC of its
 * own must reach the chain through the wallet alone, and the dev node it may
 * check a nonce against must never become a source of anything else.
 */

const ACCOUNT = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;
const WALLET_NONCE = 7;
const NODE_NONCE = 0;

// The first import transforms the whole context graph: see fatal.test.ts.
const IMPORT_TIMEOUT = 120_000;

afterEach(() => {
	// The stubbed globals stay, for the file's own worker: a connection an app
	// builds beside its main one looks for wallets on a timer, which may fire
	// after the test that built it.
	vi.resetModules();
	vi.restoreAllMocks();
	vi.doUnmock('#lib/kit/env.js');
});

async function devContext(env: {
	PUBLIC_NODE_URL: string;
	PUBLIC_DEV_NODE_URL: string;
}) {
	vi.resetModules();
	vi.doMock('#lib/kit/env.js', async (importOriginal) => ({
		...(await importOriginal<Record<string, unknown>>()),
		PUBLIC_CHAIN_INFO_NODE_URL: '',
		PUBLIC_WALLET_HOST: '',
		PUBLIC_USE_BURNER_WALLET: '',
		PUBLIC_ENS_NODE_URL: '',
		PUBLIC_INDEXER_ENABLED: '',
		...env,
	}));
	vi.stubGlobal('window', {
		location: new URL('http://localhost/'),
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => true,
	});
	vi.spyOn(console, 'warn').mockImplementation(() => {});

	const nodeRequests: {url: string; method: string}[] = [];
	vi.stubGlobal('fetch', async (url: string, init?: {body?: string}) => {
		nodeRequests.push({
			url: String(url),
			method: JSON.parse(init?.body ?? '{}').method,
		});
		return Response.json({jsonrpc: '2.0', id: 1, result: `0x${NODE_NONCE}`});
	});

	const sentNonces: number[] = [];
	const provider = {
		request: async ({method, params}: {method: string; params?: any[]}) => {
			if (method === 'eth_chainId') return '0x7a69';
			if (method === 'eth_getTransactionCount') return `0x${WALLET_NONCE}`;
			if (method === 'eth_sendTransaction') {
				sentNonces.push(Number(params![0].nonce));
				return `0x${'11'.repeat(32)}`;
			}
			throw new Error(`${method} is not answered here`);
		},
	};

	const {deployments} = await import('#lib/deployments-store.js');
	const {createContext} = await import('#lib/context/index.js');
	const chain = {
		...deployments.get().chain,
		id: 31337,
		rpcUrls: {default: {http: []}},
	} as never;
	const connection = {
		...writable({
			step: 'WalletConnected',
			mechanism: {type: 'wallet', name: 'Test'},
			account: {address: ACCOUNT},
			wallet: {},
		}),
		provider,
		targetStep: 'WalletConnected',
		isTargetStepReached: () => true,
	};
	// What the connection is told to read through.
	let connectionNodes: unknown[] = [];
	const {context} = createContext({
		establishConnection: ({nodeURL, chainInfoNodeURL}) => {
			connectionNodes = [nodeURL, chainInfoNodeURL];
			return {
				connection,
				chainInfo: chain,
				walletClient: createWalletClient({chain, transport: custom(provider)}),
				publicClient: createPublicClient({chain, transport: custom(provider)}),
				account: readable(ACCOUNT),
				signer: readable(undefined),
				deployments: {
					...readable({...deployments.get(), chain}),
					get: () => ({...deployments.get(), chain}),
				},
				forceRpcFailure: writable(false),
				// Where a connection says which node it reads through, as one of
				// several worlds does.
				nodeURL,
			} as never;
		},
	});
	return {context, nodeRequests, sentNonces, connectionNodes};
}

async function send(
	context: Awaited<ReturnType<typeof devContext>>['context'],
) {
	const executor = get(context.accountExecutor);
	if (executor.status !== 'ready') throw new Error(executor.status);
	await executor.client.sendTransaction({
		account: executor.account,
		to: ACCOUNT,
		value: 1n,
		chain: undefined,
		metadata: {type: 'unknown', name: 'test', data: []},
	} as never);
}

describe('a wallet whose nonce predates a restart of the dev node', () => {
	it(
		'with a node of its own, the app sends the nonce of the node and warns of nothing',
		async () => {
			const {context, sentNonces} = await devContext({
				PUBLIC_NODE_URL: 'http://app-node',
				PUBLIC_DEV_NODE_URL: 'http://dev-node',
			});
			const stop = context.nonceCache.subscribe(() => {});
			await send(context);
			expect(sentNonces).toEqual([NODE_NONCE]);
			expect(get(context.nonceCache).status).not.toBe('cache');
			stop();
		},
		IMPORT_TIMEOUT,
	);

	it(
		'wallet-only, the app sends the nonce of the wallet, warns before, and asks the dev node only for the nonce to compare',
		async () => {
			const {context, nodeRequests, sentNonces, connectionNodes} =
				await devContext({
					PUBLIC_NODE_URL: '',
					PUBLIC_DEV_NODE_URL: 'http://dev-node',
				});
			expect(context.hasAppRpc).toBe(false);
			expect(connectionNodes).toEqual([undefined, undefined]);
			const stop = context.nonceCache.subscribe(() => {});
			await vi.waitFor(() =>
				expect(get(context.nonceCache)).toEqual({
					status: 'cache',
					walletNonce: WALLET_NONCE,
					nodeNonce: NODE_NONCE,
				}),
			);
			const checks = nodeRequests.length;
			await send(context);

			expect(sentNonces).toEqual([WALLET_NONCE]);
			// The check asked, before the send, and the send asked nothing.
			expect(checks).toBeGreaterThan(0);
			expect(nodeRequests).toHaveLength(checks);
			for (const request of nodeRequests) {
				expect(request).toEqual({
					url: 'http://dev-node',
					method: 'eth_getTransactionCount',
				});
			}
			stop();
		},
		IMPORT_TIMEOUT,
	);

	it(
		'wallet-only with no dev node either, nothing leaves for a node',
		async () => {
			const {context, nodeRequests, sentNonces} = await devContext({
				PUBLIC_NODE_URL: '',
				PUBLIC_DEV_NODE_URL: '',
			});
			const stop = context.nonceCache.subscribe(() => {});
			await send(context);
			expect(sentNonces).toEqual([WALLET_NONCE]);
			expect(nodeRequests).toEqual([]);
			expect(get(context.nonceCache).status).toBe(false);
			stop();
		},
		IMPORT_TIMEOUT,
	);
});
