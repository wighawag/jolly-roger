import type {NodeOptions, SlimNode} from 'webevm';
import {announceHead} from '#lib/indexer/heads.js';
import {createFastPathProvider} from '#lib/core/connection/fast-path.js';
import type {EIP1193ProviderLike} from './types.js';
import {loadWebevm} from './webevm.js';
import {WEBSOCKET_NODE_HARMLESS} from './websocket-node.js';

/**
 * THE NODE A WORLD RUNS ON: webevm's (in the tab, on this thread or in a
 * Worker) or one outside the tab (`./websocket-node.ts`), behind one shape.
 *
 * `ownHeads`: the node tells its own heads through `onNewHead`, the blocks the
 * tab did not mine included (a native node's `evmnode_waitForHead`), so the
 * world announces those rather than guessing from the requests it saw. Read
 * at each request, so a node that loses its wake is announced after them again.
 */
export type WorldNode = SlimNode & {readonly ownHeads?: boolean};

/** What makes a world's node from the options below. */
export type WorldNodeFactory = (options?: NodeOptions) => Promise<WorldNode>;

/** webevm's own factory, imported only when it is used (`./webevm.ts`). */
const inTabNode: WorldNodeFactory = async (options) =>
	(await loadWebevm()).createNode(options);

/**
 * THE CHAIN IN THE TAB.
 *
 * `webevm` is execution-only: it holds no keys and answers `eth_accounts`,
 * `eth_sendTransaction` and `eth_sign` with a real `-32601`. That is not a gap
 * to work around, it is the reason a world can be honest about who signs -
 * everything is a signed raw transaction, exactly as it is against a remote
 * chain, so nothing in the app takes a different path because the chain is
 * local.
 */
export type EmbeddedNode = {
	chainId: number;
	/** The EIP-1193 surface the app's clients and the wallet both talk to. */
	provider: EIP1193ProviderLike;
	/** The node itself, for the things only its owner may do: mine, dump, load. */
	node: WorldNode;
	dispose(): Promise<void>;
};

export type StartEmbeddedNodeParams = {
	chainId: number;
	/** Pre-funded accounts. See `provision.ts` for the rest of what a player needs. */
	initialBalances?: Record<string, bigint>;
	persistence?: NodeOptions['persistence'];
	blockGasLimit?: bigint;
	/**
	 * How many blocks below the head stay readable. Defaults to
	 * `STATE_HISTORY_BLOCKS`; see there for why a world needs any at all.
	 */
	stateHistoryBlocks?: number;
	/**
	 * The node factory. Injected ONLY so a caller can supply a Worker-hosted node
	 * (`createWorkerNode`), a node outside the tab (`./websocket-node.ts`) or a
	 * faster engine without this module knowing about any. Defaults to webevm's
	 * main-thread one, imported when it is first used.
	 */
	createNode?: WorldNodeFactory;
	/**
	 * Whether the provider takes the fast path (`#lib/core/connection/fast-path.js`):
	 * raw sends as `eth_sendRawTransactionSync`, every wait answered from the
	 * receipt it returned, and the fill done here when the caller gave its gas.
	 * Default `true`; see {@link startEmbeddedNode}.
	 */
	fastPath?: boolean;
};

/**
 * MINING IS `auto` AND HAS NO INTERVAL, and this is the decision most likely to
 * be "fixed" by someone who has not measured it.
 *
 * An embedded world does not run on a clock. It serves single-player and
 * hotseat, where the human decides when a turn ends, so it runs the MANUAL
 * cycle policy: both phase durations are zero and the cycle moves because
 * somebody pushed it. Nothing reads a block time, so blocks mined on a timer
 * would be blocks nobody reads.
 *
 * An interval also COSTS two things rather than merely wasting CPU. It creates
 * a mempool, and in the tab there is no second node holding it, so a
 * transaction resident in it exists in exactly one place; automine mines one
 * block per raw transaction, so nothing is ever resident. And it moves the
 * chain's clock underneath an app that has deliberately been given no clock.
 *
 * THE ONE THING TO KNOW BEFORE DEPLOYING A *TIMED* GAME IN THE TAB, measured
 * 2026-09-19: `eth_call` runs against the LAST MINED BLOCK, with that block's
 * timestamp, and under automine a block exists only where a transaction
 * happened. So between transactions everything the app READS is frozen at the
 * last one: a timed game still reads its commit phase after that phase closed,
 * until something mines. (An estimate, `eth_estimateGas` with no block, was
 * frozen with it, and refused the reveal; since webevm 0.17 it runs in the next
 * block, at the time that block would have.) That is not a bug to route around
 * here; it is what makes `Manual` the policy an embedded world runs, and a timed
 * embedded world would need blocks mined for the sole purpose of advancing a
 * clock.
 */
const MINING = {type: 'auto'} as const;

/**
 * THE NODE KEEPS THE LAST 64 BLOCKS READABLE, because a reader that wants
 * several reads to describe ONE block pins them to a block it has just been told
 * is the head, and under automine the head moves whenever anybody sends anything:
 * a seat the world plays, the player's own commit. The polling state store
 * downstream does exactly that (template-commit-reveal's `onchain/state.ts`
 * reads the head, and its games pin each `readContract` batch to it), so this is
 * the mechanism's to answer, not each app's.
 *
 * Up to webevm 0.7.0 the node ignored the pin and answered from the head. Since
 * 0.8.0 it refuses a state read below its head unless it keeps a window of
 * history (`-32000 historical state not available`), and a refused poll backs
 * off behind the health banner. Found reviewing the webevm 0.9.0 cascade
 * (2026-10-26); `test/lib/embedded/node.test.ts` pins it.
 *
 * WHY 64. The window only has to outlast the gap between a reader learning the
 * head and its last pinned call, which is milliseconds, in which a world mines
 * at most a handful of blocks (one per transaction its seats and the player
 * send). 64 is that with a wide margin. It is not free: webevm keeps, per
 * retained block, the prior value of every key the block changed (about 300
 * bytes each, its README's "What it costs"), and the persisted base dump
 * carries them, so a window of thousands would grow every compaction (since
 * webevm 0.11 a block appends a record of its own, and the whole state is
 * rewritten only every 256 records and when idle).
 */
export const STATE_HISTORY_BLOCKS = 64;

/**
 * THE FORK EVERY CHAIN IN THE TAB RUNS, named here rather than left to webevm's
 * default, so that it changes only when this line does.
 *
 * A saved world can only be loaded into a node on the fork it was mined on (a
 * chain's block hashes depend on its fork), and webevm moves its default when a
 * fork ships (Cancun to Osaka in 0.10). Left to the default, a webevm upgrade
 * would silently make every saved world unloadable. Moving this line does the
 * same, so it is a decision: the player is then told their world cannot be
 * restored and offered a fresh one (`#lib/offline-world.js`).
 *
 * Osaka, webevm's latest, since 0.11 (worlds saved before that ran Cancun and
 * are not kept: decided 2026-12-15). Every contract of the tree targets Cancun
 * or older, which Osaka runs unchanged; what differs is gas (a transaction is
 * capped at 16,777,216 gas, EIP-7825, and calldata costs a floor, EIP-7623).
 */
export const EMBEDDED_HARDFORK = 'osaka' as const;

/**
 * THE REQUESTS AFTER WHICH THE HEAD HAS MOVED, so the node says so
 * (`announceHead`, `#lib/indexer/heads.js`) and an indexer folding this chain
 * folds the block at once instead of after its rest at the tip (four seconds,
 * etherfold's; measured 3.2 to 4.0 s click to board in TCR's indexed build,
 * EC0 of the embedded-chain plan on jolly-roger `work`).
 *
 * Under automine (above) a raw transaction is mined before its request
 * returns, so its answer is the moment the block exists; every sender goes
 * through this provider (the player's wallet, the world's own seats, the
 * deploy), so every receipt wakes it, whoever sent it. A request that fails
 * mined nothing and announces nothing. `node.mine()` and `node.loadState()`,
 * the owner's, are not wrapped: nothing in the tree calls them on a live world.
 */
export const HEAD_MOVING_METHODS: ReadonlySet<string> = new Set([
	'eth_sendRawTransaction',
	'eth_sendRawTransactionSync',
	'evm_mine',
	'hardhat_mine',
	'anvil_mine',
	'evm_revert',
]);

export async function startEmbeddedNode(
	params: StartEmbeddedNodeParams,
): Promise<EmbeddedNode> {
	const {
		chainId,
		initialBalances,
		persistence,
		blockGasLimit,
		stateHistoryBlocks = STATE_HISTORY_BLOCKS,
		createNode: create = inTabNode,
		fastPath = true,
	} = params;

	const node = await create({
		chainId,
		hardfork: EMBEDDED_HARDFORK,
		miningConfig: MINING,
		stateHistory: {blocks: stateHistoryBlocks},
		...(initialBalances ? {initialBalances} : {}),
		...(persistence ? {persistence} : {}),
		...(blockGasLimit === undefined ? {} : {blockGasLimit}),
	});

	// A plain object rather than the node itself: what the app's clients and the
	// wallet are handed must be an EIP-1193 surface and nothing more, so nobody
	// downstream can reach `dumpState` or `mine` off the provider they were
	// given. Rewinding the chain is the world owner's, not a caller's.
	//
	// A NODE THAT TELLS ITS OWN HEADS (`ownHeads`) is announced from those, and
	// not after the requests as well: each head would wake the indexer twice.
	const stopHeads =
		node.ownHeads === true
			? node.onNewHead(() => announceHead(chainId))
			: undefined;
	const announcing: EIP1193ProviderLike = {
		request: async (args) => {
			const result = (await node.request(
				args as Parameters<SlimNode['request']>[0],
			)) as unknown;
			if (node.ownHeads !== true && HEAD_MOVING_METHODS.has(args.method)) {
				announceHead(chainId);
			}
			return result;
		},
	};

	// THE FAST PATH, on by default: this chain answers
	// `eth_sendRawTransactionSync` and mines on receipt (automine, above), and
	// every transaction reaches it through this provider, which is the two things
	// the fast path assumes. A send then costs the fill and the sync send (just
	// the send where the caller gave its gas), and the caller's own wait for the
	// receipt costs nothing, measured in `test/lib/embedded/fast-path.test.ts`.
	// Outside the announcing layer, so a sync send still wakes the indexer.
	// Without it (`fastPath: false`) a send is three requests: fill, send, receipt.
	// A node outside the tab answers the same (pagurus' native node does), and
	// its own methods that move no nonce are named harmless, so they keep what
	// the fast path tracks.
	const provider: EIP1193ProviderLike = fastPath
		? createFastPathProvider(announcing, {
				chainId,
				harmless: WEBSOCKET_NODE_HARMLESS,
			})
		: announcing;

	return {
		chainId,
		provider,
		node,
		async dispose() {
			stopHeads?.();
			await node.dispose?.();
		},
	};
}
