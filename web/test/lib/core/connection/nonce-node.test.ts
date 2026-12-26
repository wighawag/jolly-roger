import {describe, it, expect, vi, afterEach, beforeEach} from 'vitest';
import {get, writable} from 'svelte/store';
import {createTrackedWalletClient} from '@etherkit/viem-tx-tracker';
import {withNodeNonce} from '../../../../src/lib/core/connection/nonce-cache';
import {
	createNonceCacheStore,
	resolveNonceNodes,
	type NonceCacheValue,
} from '../../../../src/lib/core/connection/nonce-cache-store';

/**
 * A stale wallet nonce on a local dev chain: corrected where the app has a node
 * of its own, only reported where it has none.
 */

const NODE = 'http://node';
const ACCOUNT = '0xaAaAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa' as const;

type Rpc = {method: string; params: unknown[]};
let asked: {url: string; body: Rpc}[];
/** The node's `pending` count, or undefined for a node that is not there. */
let nodeCount: number | undefined;

beforeEach(() => {
	asked = [];
	nodeCount = 0;
	vi.stubGlobal('fetch', async (url: string, init: {body: string}) => {
		asked.push({url, body: JSON.parse(init.body)});
		if (nodeCount === undefined) throw new TypeError('fetch failed');
		return Response.json({
			jsonrpc: '2.0',
			id: 1,
			result: `0x${nodeCount.toString(16)}`,
		});
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('resolveNonceNodes', () => {
	const base = {
		browser: true,
		appRpcUrl: undefined,
		devNodeUrl: undefined,
		chainId: 31337,
	};

	it('sends with and checks against the app RPC, whatever the dev node is', () => {
		expect(
			resolveNonceNodes({...base, appRpcUrl: NODE, devNodeUrl: 'http://dev'}),
		).toEqual({sendUrl: NODE, checkUrl: NODE});
	});

	it('only checks against the dev node when the app has no RPC', () => {
		expect(resolveNonceNodes({...base, devNodeUrl: 'http://dev'})).toEqual({
			sendUrl: undefined,
			checkUrl: 'http://dev',
		});
	});

	it('does nothing without a node, off a dev chain, or on the server', () => {
		const off = {sendUrl: undefined, checkUrl: undefined};
		const both = {...base, appRpcUrl: NODE, devNodeUrl: 'http://dev'};
		expect(resolveNonceNodes(base)).toEqual(off);
		expect(resolveNonceNodes({...both, chainId: 1})).toEqual(off);
		expect(resolveNonceNodes({...both, chainId: 11155111})).toEqual(off);
		expect(resolveNonceNodes({...both, browser: false})).toEqual(off);
	});
});

describe('withNodeNonce, under the tracker every send goes through', () => {
	function setup(walletCount: number) {
		const sent: (number | undefined)[] = [];
		const publicClient = {
			getTransactionCount: vi.fn(async () => walletCount),
			getTransaction: vi.fn(async () => {
				throw new Error('not looked up here');
			}),
		};
		const walletClient = {
			chain: {id: 31337},
			sendTransaction: async ({nonce}: {nonce?: number}) => {
				sent.push(nonce);
				// The node holds it, so its pending count moves on.
				if (nodeCount !== undefined) nodeCount++;
				return `0x${'00'.repeat(32)}`;
			},
		};
		const client = createTrackedWalletClient<undefined>().using(
			walletClient as never,
			withNodeNonce(publicClient, NODE) as never,
		);
		const send = (nonce?: number) =>
			client.sendTransaction({
				account: ACCOUNT,
				to: ACCOUNT,
				nonce,
			} as never);
		return {sent, publicClient, send};
	}

	beforeEach(() => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('sends the nonce of the node, not the one the wallet remembers', async () => {
		const {sent, send, publicClient} = setup(7);
		await send();
		await send();
		expect(sent).toEqual([0, 1]);
		expect(publicClient.getTransactionCount).not.toHaveBeenCalled();
		// Everything else is still asked of the wallet's client.
		expect(publicClient.getTransaction).toHaveBeenCalledTimes(2);
	});

	it('asks the wallet, as before, when the node does not answer', async () => {
		nodeCount = undefined;
		const {sent, send} = setup(7);
		await send();
		expect(sent).toEqual([7]);
	});

	it('does not wait long for a node that never answers', async () => {
		vi.useFakeTimers();
		vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
			const controller = new AbortController();
			setTimeout(() => controller.abort(), ms);
			return controller.signal;
		});
		vi.stubGlobal(
			'fetch',
			(_url: string, {signal}: {signal: AbortSignal}) =>
				new Promise((_, reject) =>
					signal.addEventListener('abort', () => reject(signal.reason)),
				),
		);
		const {sent, send} = setup(7);
		const sending = send();
		await vi.advanceTimersByTimeAsync(2_000);
		await sending;
		expect(sent).toEqual([7]);
	});

	it('leaves a replacement the nonce it names', async () => {
		const {sent, send} = setup(7);
		await send(3);
		expect(sent).toEqual([3]);
		expect(asked).toEqual([]);
	});
});

describe('the check before a send', () => {
	function setup(sendsUseNodeNonce: boolean) {
		const wallet = {count: 0};
		const account = writable<`0x${string}` | undefined>(ACCOUNT);
		const listeners = new Map<string, (data: unknown) => void>();
		const connection = {
			provider: {
				request: async (): Promise<string> => `0x${wallet.count.toString(16)}`,
			},
		};
		const store = createNonceCacheStore({
			connection: connection as never,
			account: account as never,
			txObserver: {
				on: (event: string, listener: (data: unknown) => void) => {
					listeners.set(event, listener);
					return () => listeners.delete(event);
				},
			} as never,
			nodeRpcUrl: 'http://dev',
			sendsUseNodeNonce,
		});
		let value: NonceCacheValue = {status: undefined};
		const stop = store.subscribe((v) => (value = v));
		return {
			wallet,
			connection,
			store,
			stop,
			current: () => value,
			strand: (nonce: number) =>
				listeners.get('intent:updated')!({
					id: 'a',
					intent: {transactions: [{from: ACCOUNT, nonce}]},
				}),
		};
	}

	beforeEach(() => {
		vi.useFakeTimers();
	});

	it('sees a node restarted after the account connected, and the reset that follows', async () => {
		const {wallet, stop, current} = setup(false);
		wallet.count = 3;
		nodeCount = 3;
		await vi.advanceTimersByTimeAsync(5_000);
		expect(current().status).toBe(false);

		nodeCount = 0; // the node is a new chain
		await vi.advanceTimersByTimeAsync(5_000);
		expect(current()).toEqual({status: 'cache', walletNonce: 3, nodeNonce: 0});

		wallet.count = 0; // the user cleared the account's activity
		await vi.advanceTimersByTimeAsync(5_000);
		expect(current().status).toBe(false);

		stop();
		asked = [];
		await vi.advanceTimersByTimeAsync(60_000);
		expect(asked).toEqual([]);
	});

	it('asks that node for the nonce and nothing else', async () => {
		const {stop} = setup(false);
		await vi.advanceTimersByTimeAsync(30_000);
		stop();
		expect(asked.length).toBeGreaterThan(3);
		for (const {url, body} of asked) {
			expect(url).toBe('http://dev');
			expect(body).toMatchObject({
				method: 'eth_getTransactionCount',
				params: [ACCOUNT, 'pending'],
			});
		}
	});

	it('is silent and asks less and less while the node is not there', async () => {
		nodeCount = undefined;
		const {wallet, stop, current} = setup(false);
		wallet.count = 3;
		await vi.advanceTimersByTimeAsync(5 * 60_000);
		expect(current().status).toBeUndefined();
		expect(asked.length).toBeLessThan(25); // 60 at the usual pace
		stop();
	});

	it('goes on after a request the wallet never answered', async () => {
		const {wallet, connection, stop, current} = setup(false);
		const {request} = connection.provider;
		connection.provider.request = () => new Promise(() => {});
		await vi.advanceTimersByTimeAsync(5_000);
		connection.provider.request = request;
		wallet.count = 3;
		await vi.advanceTimersByTimeAsync(40_000);
		expect(current().status).toBe('cache');
		stop();
	});

	it('keeps its warning while the node is on its way back up', async () => {
		const {wallet, stop, current} = setup(false);
		wallet.count = 3;
		await vi.advanceTimersByTimeAsync(5_000);
		expect(current().status).toBe('cache');
		nodeCount = undefined;
		await vi.advanceTimersByTimeAsync(5_000);
		expect(current().status).toBe('cache');
		stop();
	});

	it('does not take back the warning of a stranded transaction', async () => {
		const {stop, current, strand} = setup(false);
		await vi.advanceTimersByTimeAsync(0);
		strand(3);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(current()).toEqual({status: 'cache', walletNonce: 3, nodeNonce: 0});
		stop();
	});

	it('says nothing of a wallet that is ahead when sends use the nonce of the node', async () => {
		const {wallet, store, stop, current, strand} = setup(true);
		wallet.count = 3;
		store.recheck();
		await vi.advanceTimersByTimeAsync(30_000);
		expect(current().status).toBe(false);
		// Unless the wallet ignored that nonce, which strands the transaction.
		strand(3);
		await vi.advanceTimersByTimeAsync(0);
		expect(get(store).status).toBe('cache');
		stop();
	});
});
