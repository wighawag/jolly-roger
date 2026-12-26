import {get, writable, type Readable} from 'svelte/store';
import type {
	TransactionObserver,
	BroadcastedTransaction,
	TransactionIntent,
} from '@etherkit/tx-observer';
import type {AccountStore, ChainConnection} from './types';
import {
	detectNonceCache,
	isStrandedNonce,
	nodeNonceReader,
	type NonceCacheProvider,
	type NonceCacheStatus,
} from './nonce-cache';
import {isLocalDevChainId} from './dev-chain-id';

/**
 * Reactive detector for a wallet with a STALE CACHED NONCE on the current chain
 * (see nonce-cache.ts). It drives a warning banner.
 *
 * Primary signal is GROUND TRUTH: it watches the transaction observer and, for
 * any transaction that is still pending with a nonce ABOVE the node's next
 * expected nonce, reports `'cache'`. This is what actually strands the tx and
 * is the only signal that catches wallets like Rabby (which proxy
 * `eth_getTransactionCount` to the node, so the pre-send poll below reads
 * healthy even while they broadcast a stale nonce).
 *
 * Secondary signal is a PRE-SEND POLL: compares the wallet provider's pending
 * nonce against the node's. It catches wallets that report their locally-tracked
 * nonce (MetaMask) before any tx is sent, but silently reads healthy for Rabby.
 *
 * IT MATTERS WHERE SENDS TAKE THE WALLET'S NONCE, which is the app with no RPC of
 * its own (see {@link resolveNonceNodes}). There it repeats, because the node is
 * restarted while the page is open, long after the account connected. Where
 * sends take the node's nonce instead, a wallet that is ahead strands nothing, so
 * the poll does not warn about it and only a stranded transaction does.
 *
 * GATING is {@link nonceCacheApplies}: the caller builds the real store when it
 * holds, or {@link inactiveNonceCacheStore} otherwise, so subscribers always see
 * a stable "healthy" value at zero cost.
 */

/**
 * Whether the detector runs: in a browser, with a trusted node RPC to compare the
 * wallet against (the app's own, or the dev node an app without one checks
 * against, see {@link resolveNonceNodes}), and on a LOCAL DEV CHAIN ID (31337, 1337 or
 * rocketh's fresh-id range, see `dev-chain-id.ts`), the only chains a node
 * restart can reset under the wallet.
 *
 * Not gated on a dev BUILD: a production build pointed at a local chain (the
 * e2e's, the real-wallet suite's, a LAN box's) meets resets too, and a public
 * network never does, so the chain id is the signal and the build is not. The
 * same reasoning as the chain-reset notice (`chain-reset.ts`).
 */
export function nonceCacheApplies(params: {
	browser: boolean;
	appRpcUrl: string | undefined;
	chainId: number;
}): boolean {
	return (
		params.browser && !!params.appRpcUrl && isLocalDevChainId(params.chainId)
	);
}

/**
 * WHICH NODE EACH HALF OF THIS LISTENS TO.
 *
 * - `sendUrl`: whose nonce the app's sends carry (`withNodeNonce`). The app's own
 *   RPC and nothing else.
 * - `checkUrl`: what the wallet is compared with. The app's own RPC, or, for an
 *   app that has none, `PUBLIC_DEV_NODE_URL`.
 *
 * THE SECOND IS NOT THE APP'S RPC, and must not become one. An empty
 * `PUBLIC_NODE_URL` is how a developer runs the app as its users will, with the
 * wallet as the only way to the chain; a dev node that also served a read, or
 * a nonce, would make that a pretence. It may say what is wrong, and no more.
 */
export function resolveNonceNodes(params: {
	browser: boolean;
	appRpcUrl: string | undefined;
	devNodeUrl: string | undefined;
	chainId: number;
}): {sendUrl: string | undefined; checkUrl: string | undefined} {
	const {browser, appRpcUrl, devNodeUrl, chainId} = params;
	const checkUrl = appRpcUrl || devNodeUrl;
	if (!nonceCacheApplies({browser, appRpcUrl: checkUrl, chainId})) {
		return {sendUrl: undefined, checkUrl: undefined};
	}
	return {sendUrl: appRpcUrl || undefined, checkUrl};
}

export type NonceCacheValue = {
	/** Latest classification, or `undefined` while unknown / not yet checked. */
	status: NonceCacheStatus;
	/** The stale/broadcast nonce at the last positive detection (for the message). */
	walletNonce?: number;
	/** Node's next expected (pending) nonce at the last detection (for the message). */
	nodeNonce?: number;
};

export type NonceCacheStore = Readable<NonceCacheValue> & {
	/** Re-run the checks now (e.g. after a tx is observed stuck pending). */
	recheck: () => void;
};

/**
 * A permanently-inactive store: always `{status: false}`, no work, no subscriptions.
 * Used when detection is not applicable (see {@link nonceCacheApplies}).
 */
export const inactiveNonceCacheStore: NonceCacheStore = {
	subscribe: writable<NonceCacheValue>({status: false}).subscribe,
	recheck: () => {},
};

/** How often the pre-send poll repeats, where it does. */
const POLL_INTERVAL_MS = 5_000;
/** And at most, while the node does not answer: it may not be running at all. */
const MAX_POLL_INTERVAL_MS = 15_000;
/** A wallet has no deadline of its own, and one it never answers must not end it. */
const POLL_TIMEOUT_MS = 20_000;

/** A pending (still-in-flight) broadcast tx has no final inclusion yet. */
function isPending(tx: BroadcastedTransaction): boolean {
	const inclusion = tx.state?.inclusion;
	// No state yet, or explicitly in mempool / not-found => still pending. Only
	// 'Included' or 'Dropped' are terminal (and thus not "stranded").
	return (
		inclusion === undefined ||
		inclusion === 'InMemPool' ||
		inclusion === 'NotFound'
	);
}

export function createNonceCacheStore(params: {
	connection: ChainConnection;
	account: AccountStore;
	txObserver: TransactionObserver;
	/** The trusted node RPC url to compare the wallet against. */
	nodeRpcUrl: string;
	/** Whether sends carry the node's nonce, whatever the wallet remembers. */
	sendsUseNodeNonce: boolean;
}): NonceCacheStore {
	const {connection, account, txObserver, nodeRpcUrl, sendsUseNodeNonce} =
		params;

	const store = writable<NonceCacheValue>({status: undefined});

	let currentAccount: `0x${string}` | undefined;

	// Whether the 'cache' now shown came from the poll, which may then take it
	// back. One raised by a stranded transaction is not the poll's to clear.
	let raisedByPoll = false;

	// Local mirror of the observer's intents, kept in sync from its events (the
	// observer exposes no getter). Keyed by intent id.
	const intents = new Map<string, TransactionIntent>();

	function setStatus(value: NonceCacheValue) {
		store.set(value);
	}

	// --- Primary: ground-truth from broadcast transactions --------------------

	// Guard so a heal (no stranded tx now) does not clobber a still-valid warning
	// mid-flight; each scan is authoritative for the txs it saw.
	let scanToken = 0;

	async function scanObservedTransactions() {
		const token = ++scanToken;
		const address = currentAccount;
		if (!address) return;

		// Collect this account's pending, nonce-bearing broadcast txs across all
		// intents. `getIntents` is a snapshot; the observer emits when it changes.
		const pendingTxs: BroadcastedTransaction[] = [];
		for (const intent of intents.values()) {
			for (const tx of intent.transactions) {
				if (tx.from?.toLowerCase() !== address.toLowerCase()) continue;
				if (tx.nonce === undefined) continue;
				if (!isPending(tx)) continue;
				pendingTxs.push(tx);
			}
		}
		if (pendingTxs.length === 0) {
			// Nothing pending to be stranded. Do not force-heal a poll-based warning;
			// only clear if we currently hold a ground-truth 'cache'.
			return;
		}

		const nodePending = await nodeNonceReader(nodeRpcUrl, address)();
		if (token !== scanToken) return; // superseded
		if (nodePending === undefined) return; // cannot decide, stay silent

		let worst: number | undefined;
		for (const tx of pendingTxs) {
			if (isStrandedNonce({txNonce: tx.nonce, nodePending, pending: true})) {
				worst = worst === undefined ? tx.nonce! : Math.max(worst, tx.nonce!);
			}
		}

		if (worst !== undefined) {
			raisedByPoll = false;
			setStatus({status: 'cache', walletNonce: worst, nodeNonce: nodePending});
		}
	}

	// --- Secondary: pre-send poll on connect / account change -----------------

	let pollToken = 0;

	/** Resolves to whether the wallet and the node could be compared. */
	async function pollWalletVsNode(
		address: `0x${string}` | undefined,
	): Promise<boolean> {
		const token = ++pollToken;
		if (!address) {
			raisedByPoll = false;
			setStatus({status: false});
			return true;
		}

		const provider = connection.provider as unknown as
			NonceCacheProvider | undefined;
		if (!provider || typeof provider.request !== 'function') {
			setStatus({status: undefined});
			return false;
		}

		const readNode = nodeNonceReader(nodeRpcUrl, address);
		let nodeNonce: number | undefined;
		let status: NonceCacheStatus;
		try {
			status = await detectNonceCache({
				provider,
				address,
				readNode: async () => {
					nodeNonce = await readNode();
					return nodeNonce;
				},
			});
		} catch {
			status = undefined;
		}
		if (token !== pollToken) return true;
		// The app's sends do not take the wallet's nonce: ahead or not, they mine.
		if (status === 'cache' && sendsUseNodeNonce) status = false;

		// Only let the poll SET a warning or a fresh healthy read; never let it
		// clear a ground-truth 'cache' already raised from a broadcast tx.
		if (status === 'cache') {
			let walletNonce: number | undefined;
			try {
				const raw = await provider.request({
					method: 'eth_getTransactionCount',
					params: [address, 'pending'],
				});
				walletNonce = typeof raw === 'string' ? Number(raw) : (raw as number);
				if (!Number.isFinite(walletNonce)) walletNonce = undefined;
			} catch {
				walletNonce = undefined;
			}
			if (token !== pollToken) return true;
			if (heldStatus() !== 'cache') raisedByPoll = true;
			setStatus({status: 'cache', walletNonce, nodeNonce});
			return true;
		}

		// Keep a warning a stranded transaction raised, and one the poll raised
		// until the wallet and the node agree: a node on its way back up says
		// nothing about the wallet.
		if (heldStatus() !== 'cache' || (raisedByPoll && status === false)) {
			raisedByPoll = false;
			setStatus({status});
		}
		return status !== undefined;
	}

	function heldStatus(): NonceCacheStatus {
		return get(store).status;
	}

	// The node is restarted while the page is open, so once per account is too
	// early to see it. One poll at a time, and slower while nothing answers.
	let repeatTimer: ReturnType<typeof setTimeout> | undefined;

	function repeatPoll(delay: number) {
		repeatTimer = setTimeout(async () => {
			const current = repeatTimer;
			const answered =
				!currentAccount ||
				(await Promise.race([
					pollWalletVsNode(currentAccount),
					new Promise<false>((resolve) =>
						setTimeout(() => resolve(false), POLL_TIMEOUT_MS),
					),
				]));
			if (repeatTimer !== current) return; // stopped meanwhile
			repeatPoll(
				answered ? POLL_INTERVAL_MS : Math.min(delay * 2, MAX_POLL_INTERVAL_MS),
			);
		}, delay);
	}

	// --- Lifecycle ------------------------------------------------------------

	let unsubscribeAccount: (() => void) | undefined;
	let offObserver: (() => void)[] = [];

	function start() {
		unsubscribeAccount = account.subscribe((address) => {
			currentAccount = address;
			// New/changed account (incl. reconnect after a wallet reset, which heals
			// it): re-run both signals from a clean slate.
			void pollWalletVsNode(address);
			void scanObservedTransactions();
		});
		if (!sendsUseNodeNonce) repeatPoll(POLL_INTERVAL_MS);

		const onIntentEvent = (data: {id: string; intent: TransactionIntent}) => {
			intents.set(data.id, data.intent);
			void scanObservedTransactions();
		};
		const onIntentsAdded = (data: Record<string, TransactionIntent>) => {
			for (const [id, intent] of Object.entries(data)) intents.set(id, intent);
			void scanObservedTransactions();
		};
		const onIntentsRemoved = (ids: string[]) => {
			for (const id of ids) intents.delete(id);
		};
		const onIntentsCleared = () => {
			intents.clear();
		};
		offObserver = [
			txObserver.on('intent:updated', onIntentEvent),
			txObserver.on('intent:state', onIntentEvent),
			txObserver.on('intents:added', onIntentsAdded),
			txObserver.on('intents:removed', onIntentsRemoved),
			txObserver.on('intents:cleared', onIntentsCleared),
		];

		return stop;
	}

	function stop() {
		scanToken++;
		pollToken++;
		clearTimeout(repeatTimer);
		repeatTimer = undefined;
		unsubscribeAccount?.();
		unsubscribeAccount = undefined;
		for (const off of offObserver) off();
		offObserver = [];
		intents.clear();
	}

	let refCount = 0;
	let stopLifecycle: (() => void) | undefined;

	return {
		subscribe(run, invalidate) {
			if (refCount === 0) stopLifecycle = start();
			refCount++;
			const unsub = store.subscribe(run, invalidate);
			return () => {
				unsub();
				refCount--;
				if (refCount === 0) {
					stopLifecycle?.();
					stopLifecycle = undefined;
				}
			};
		},
		recheck: () => {
			void pollWalletVsNode(currentAccount);
			void scanObservedTransactions();
		},
	};
}
