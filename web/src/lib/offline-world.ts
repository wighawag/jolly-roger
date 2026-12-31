import {get, writable, type Readable} from 'svelte/store';
import {createIndexedDBDeploymentStore} from '@rocketh/web';
import {
	createEmbeddedWorld,
	restoreIsCoherent,
	type EmbeddedWorld,
	type EmbeddedWorldSpec,
	type ProvisionParams,
} from '#lib/embedded/index.js';
import type {ProvisionResult} from '#lib/embedded/world.js';
import {mintChainId, rememberChainId} from '#lib/embedded/chain-id.js';
import {startEmbeddedNode} from '#lib/embedded/node.js';
import {
	offlineWorldNode,
	type OfflineWebSocketNode,
} from '#lib/offline-node.js';
import type {Context} from '#lib/context/types.js';

/**
 * AN OFFLINE WORLD'S BOOT, THE HALF EVERY APP'S IS THE SAME: open the world,
 * keep its boot, and connect its wallet.
 *
 * `#lib/embedded/index.js` is the mechanism (a chain in the tab, a deploy on it, a
 * connection to it) and knows nothing of this app's worker or of where a
 * browser remembers its world. `#lib/offline.js` is the app's composition: WHICH
 * scripts, WHICH accounts, what a player is given. This module is between the
 * two, and it exists because every app built from this template wrote it again:
 * the same opener, the same memo, the same connect, copied into each game's
 * `offline.ts` with four things changed. Those four are its parameters; the
 * rest is here once.
 *
 * Every name a world persists under (the chain id's key, the two databases) is
 * a WIRE: a world a browser already holds must restore across any change to
 * this file, so the key is the caller's and the database names are the ones
 * every copy has always used.
 */

/** What a world deploys, and who it deploys as. Everything else is the opener's. */
export type OfflineWorldDeployment = Pick<
	EmbeddedWorldSpec,
	| 'rocketh'
	| 'scripts'
	| 'accounts'
	| 'environment'
	| 'data'
	| 'initialBalances'
	| 'expectedContracts'
>;

export type OpenOfflineWorldParams = {
	/**
	 * Where this browser remembers its world's chain id. The caller's, and a
	 * wire: changing it starts every player's world again.
	 */
	chainIdKey: string;
	deployment: OfflineWorldDeployment;
	/**
	 * The chain's own properties, usually the deploy config's for the local
	 * chain (what denominates gas in a game's units). Two are always replaced:
	 * see {@link OFFLINE_CHAIN_TIMING}.
	 */
	chainProperties?: Record<string, unknown>;
	/**
	 * Everything the player is given before they start, run once the deploy has.
	 * The mechanism's hook, told the world's chain id as well.
	 */
	provision?: (
		params: ProvisionParams & {chainId: number},
	) => Promise<ProvisionResult>;
	/** What the boot is doing, for the page to say while it waits. */
	onStep?: (what: string) => void;
	/**
	 * WHERE THE CHAIN RUNS. Unset: in this tab (webevm, in a Worker when there
	 * is one). `{webSocket}`: on an EVM node outside the tab, reached over a
	 * loopback WebSocket (a native node, pagurus' `evm_chain` module), which
	 * keeps the world under its chain's database name and persists it itself;
	 * webevm is then never fetched (`#lib/offline-node.js`). The app decides
	 * from what its host tells it (a shell's own client, never the user agent).
	 */
	node?: {webSocket: OfflineWebSocketNode};
	/** Defaults to `localStorage`. */
	storage?: {
		getItem(key: string): string | null;
		setItem(key: string, value: string): void;
	};
};

/**
 * THE PROPERTIES EVERY IN-TAB CHAIN HAS, whatever the deploy config says.
 *
 * A block exists only where a transaction happened, so a "block time" here
 * measures how long the player thought about their move. One second is the
 * honest floor to give anything that polls.
 *
 * ZERO CONFIRMATIONS, and it is the honest number rather than a workaround. The
 * observer's test is `latestBlockNumber - blockNumber >= finality`, and under
 * automine the NEWEST transaction is always in the latest block, so a
 * confirmation above it never arrives. Measured: with `finality: 1` an
 * operation sits in the account ledger forever as `{inclusion: 'Included',
 * outcome: 'Success', final: false}`; with zero it completes and is retired.
 * (It is NOT what once left every transaction spinning: that was the tab-leader
 * namespace in `context/core.ts`, and the spinner is about inclusion.)
 * Confirmations buy protection from a REORG, and a chain in one tab has no
 * competing producer to reorg it; the only way its state goes backwards is
 * `loadState`, an explicit rewind by the world's own owner, which no number of
 * confirmations defends against.
 *
 * NEVER `blocksOnDemand`, though its blocks are made on demand too: that says the
 * chain's time is the clock's (`core/connection/chain-clock.ts`), and a chain in a
 * tab has a time of its own, its last block's.
 */
export const OFFLINE_CHAIN_TIMING = {
	averageBlockTimeMs: 1000,
	finality: 0,
	blocksOnDemand: false,
};

/**
 * Boot (or restore) this browser's offline world.
 *
 * PERSISTED BY DEFAULT, which is the answer to "should an offline game come
 * back when you reload". Yes, and it costs nothing to say so: webevm keeps its
 * chain in IndexedDB (a record per block over a base dump, since 0.11, so a
 * block costs that block however long the chain is) and `@rocketh/web` keeps
 * the deployment records the same way, so a reload restores the chain AND
 * skips the deploy rather than building a second game beside the first. Both
 * are namespaced by the chain id, so two worlds never share a database.
 *
 * It is also what makes the operations ledger honest. That ledger already
 * persists (keyed by chain id), and without a persisted chain it would come
 * back describing transactions on a chain that no longer exists. Persisting the
 * chain and persisting the pending transactions are not two decisions.
 *
 * The id is minted once and remembered under `chainIdKey`, because it is what
 * keys everything the player keeps (see `#lib/embedded/chain-id.js`); on an
 * incoherent restore a new one is minted and remembered there instead.
 */
export async function openOfflineWorld(
	params: OpenOfflineWorldParams,
): Promise<EmbeddedWorld> {
	const storage = params.storage ?? localStorage;
	const chainId = rememberChainId({storage, key: params.chainIdKey});
	return openAt(chainId, params, storage);
}

async function openAt(
	chainId: number,
	params: OpenOfflineWorldParams,
	storage: NonNullable<OpenOfflineWorldParams['storage']>,
): Promise<EmbeddedWorld> {
	const {deployment, provision, onStep} = params;
	const webSocket = params.node?.webSocket;
	onStep?.(
		webSocket
			? 'opening the world on its node'
			: 'starting a chain in this tab',
	);

	const deploymentStore = await createIndexedDBDeploymentStore({
		db: `offline-world-deployments:${chainId}`,
	});

	// THE RESTORE IS CHECKED BEFORE ANYTHING IS DEPLOYED. Three stores persist
	// independently and nothing makes them atomic; records that outlive their
	// chain make rocketh skip a deploy it believes it has done, and the script
	// then reads a contract that is not there. Asking afterwards is too late:
	// the boot throws first, which is how this was found.
	//
	// A NEW ID rather than a repair. Everything the player kept is keyed by the
	// chain id (the operations ledger, and in a game its submissions), so
	// reusing it would mix records describing a chain that no longer exists
	// into one that does. Minting orphans them instead, which is what they are.
	//
	// THE PROBE RUNS WHERE THE WORLD'S NODE WILL (a Worker, in a browser), so
	// loading the dump does not stall the page either, and it is GONE before
	// the real node opens the same database: disposed, every request it was
	// sent settled, and its Worker terminated (`released`). It sends nothing,
	// and webevm writes nothing before a node's first block or state cheat
	// (since 0.11.1; 0.11.0 wrote at construction), so nothing of it can be
	// saved over the real node's chain; waiting is what makes that a fact rather
	// than an argument. See `#lib/offline-node.js`.
	//
	// THE PROBE IS GIVEN THE WORLD'S GENESIS, though it deploys nothing. A
	// reload restores exactly the saved state: genesis options apply to a new
	// chain only. webevm 0.11.0 wrote block 0 at construction, so a probe opened
	// without the balances left an unfunded one that the world's node restored,
	// and every first boot's deploy failed for want of gas. webevm no longer
	// writes it, and a chain that never mined is forgotten below anyway, so this
	// is a second guard: a probe opened with the world's own options can never
	// write a genesis the world would not.
	//
	// A SAVED CHAIN WEBEVM WILL NOT LOAD is a world that cannot be restored, and
	// the PLAYER is told, rather than handed a fresh world in its place: the boot
	// fails with an {@link UnrestorableWorldError}, which says so and is marked
	// `unrestorable` on the boot's status, and the page's way out of a failed
	// boot (start a fresh chain) is what orphans it, on the player's word.
	// webevm refuses rather than serve a chain different from the one saved (a
	// damaged store, two writers, a webevm that replays it differently, a chain
	// mined on a fork other than `EMBEDDED_HARDFORK`), and writes nothing,
	// so the old database is kept, never deleted.
	//
	// A CHAIN THAT NEVER MINED A BLOCK IS FORGOTTEN before the world's node opens
	// it. It holds a genesis and nothing else (webevm 0.11.0 left one when a
	// first boot's deploy failed, and browsers still hold those stores), and
	// webevm restores a saved genesis as it is, so a
	// developer who fixes the failure by funding another account would reload
	// into the old genesis again. Forgotten, block 0 is built from today's
	// options, as it was before 0.11. Nothing is lost: no block, no record.
	const db = `offline-world-chain:${chainId}`;
	const probeNode = offlineWorldNode({db, ...(webSocket ? {webSocket} : {})});
	let coherent: boolean;
	let neverMined = false;
	try {
		const probe = await startEmbeddedNode({
			chainId,
			...(deployment.initialBalances
				? {initialBalances: {...deployment.initialBalances}}
				: {}),
			createNode: probeNode.createNode,
		});
		try {
			coherent = await restoreIsCoherent({
				provider: probe.provider,
				vfs: deploymentStore.vfs,
			});
			const head = await probe.provider.request({method: 'eth_blockNumber'});
			neverMined = BigInt(head as string) === 0n;
		} finally {
			await probe.dispose();
		}
	} catch (error) {
		if (isUnloadableChain(error)) throw new UnrestorableWorldError(error);
		throw error;
	} finally {
		await probeNode.released();
	}
	if (coherent && neverMined) await probeNode.forget();
	if (!coherent) {
		onStep?.('starting a fresh chain');
		const fresh = mintChainId();
		storage.setItem(params.chainIdKey, String(fresh));
		return openAt(fresh, params, storage);
	}

	const worldNode = offlineWorldNode({db, ...(webSocket ? {webSocket} : {})});
	return createEmbeddedWorld({
		chainId,
		chain: {
			name: 'Offline',
			nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
			properties: {...params.chainProperties, ...OFFLINE_CHAIN_TIMING},
		},
		rocketh: deployment.rocketh,
		...(deployment.environment !== undefined
			? {environment: deployment.environment}
			: {}),
		scripts: [...deployment.scripts],
		...(deployment.data ? {data: {...deployment.data}} : {}),
		accounts: {...deployment.accounts},
		...(deployment.initialBalances
			? {initialBalances: {...deployment.initialBalances}}
			: {}),
		...(deployment.expectedContracts
			? {expectedContracts: [...deployment.expectedContracts]}
			: {}),
		// IN A WORKER whenever there is one, with its IndexedDB persistence built
		// inside it; on this thread otherwise; or on the WebSocket node. See
		// `#lib/offline-node.js`.
		createNode: worldNode.createNode,
		deploymentStore,
		...(provision
			? {provision: (provisioning) => provision({...provisioning, chainId})}
			: {}),
	});
}

/**
 * THE WORLD SAVED IN THIS BROWSER CANNOT BE LOADED by this version of the app.
 * Its message is for the player, and webevm's own is its `detail` (and its
 * `cause`). See `openOfflineWorld` for what happens next: nothing, until the
 * player chooses a fresh chain. It names neither a chain nor a button, since
 * each app words both its own way (here "Start a fresh chain", a game's
 * "Leave this table").
 */
export class UnrestorableWorldError extends Error {
	readonly detail: string;
	constructor(cause: unknown) {
		const detail = cause instanceof Error ? cause.message : String(cause);
		super(
			'What was saved in this browser can no longer be loaded (it was made by an older ' +
				'version of this app, or its saved data is damaged). Start afresh to keep playing; ' +
				'the old one cannot be recovered.',
			{cause},
		);
		this.name = 'UnrestorableWorldError';
		this.detail = detail;
	}
}

/**
 * webevm's two refusals of a saved chain at `createNode`: one that would replay
 * differently ("refusing to load the saved chain", its README's recovery
 * section) and one mined on another fork. Matched on the message, the only
 * thing that crosses from the Worker intact.
 */
function isUnloadableChain(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return (
		message.includes('refusing to load the saved chain') ||
		message.includes('this state was dumped from a node running hardfork')
	);
}

export type OfflineBootStatus<Ready extends object> =
	| {step: 'Idle'}
	| {step: 'Booting'; what: string}
	| ({step: 'Ready'} & Ready)
	| {
			step: 'Failed';
			error: string;
			/**
			 * The world saved in this browser cannot be loaded at all
			 * ({@link UnrestorableWorldError}): booting it again fails again, and
			 * only a fresh chain plays. For a page whose failed boot offers more
			 * than a fresh chain (a "try again"), to offer only that.
			 */
			unrestorable?: true;
	  };

export type OfflineBoot<Ready extends object, Args extends unknown[]> = {
	/** What the page renders. */
	status: Readable<OfflineBootStatus<Ready>>;
	/** Boot, or join the boot already started. Never rejects: a failure is `Failed`. */
	start(...args: Args): Promise<OfflineBootStatus<Ready>>;
	/** The boot in flight or done, if any: what letting go of the world waits on. */
	current(): Promise<OfflineBootStatus<Ready>> | undefined;
};

/**
 * THE WORLD'S BOOT, KEPT: one per app, lazy, and retried after a failure.
 *
 * Lazy because nothing may happen at import time: a world reaches for
 * IndexedDB-shaped things and announces a wallet on `window`, and the app
 * prerenders (ADR-0002). Nothing runs until a page starts it.
 *
 * App-scoped because a world is STATE, not a view. Route-scoped would boot a
 * fresh chain on every navigation, so visiting another page and coming back
 * would be a new game: the player's own chain, thrown away by the router. So a
 * second `start` joins the first, whatever it is given (a world that is
 * already building keeps what it was started with).
 *
 * A FAILED BOOT IS DROPPED so a retry is possible: a failure is usually a
 * missing dependency or a deploy script throwing, and both are things a
 * developer fixes and reloads into.
 *
 * `build` reports its steps through `booting` and returns what `Ready`
 * carries; the status is `Ready` once it has returned.
 */
export function createOfflineBoot<
	Ready extends object,
	Args extends unknown[] = [],
>(
	build: (booting: (what: string) => void, ...args: Args) => Promise<Ready>,
): OfflineBoot<Ready, Args> {
	const status = writable<OfflineBootStatus<Ready>>({step: 'Idle'});
	const booting = (what: string) => status.set({step: 'Booting', what});
	let pending: Promise<OfflineBootStatus<Ready>> | undefined;

	return {
		status: {subscribe: status.subscribe},
		start(...args) {
			if (!pending) {
				pending = build(booting, ...args).then(
					(ready) => {
						const value = {...ready, step: 'Ready'} as OfflineBootStatus<Ready>;
						status.set(value);
						return value;
					},
					(err: unknown) => {
						pending = undefined;
						const failure: OfflineBootStatus<Ready> = {
							step: 'Failed',
							error: err instanceof Error ? err.message : String(err),
							...(err instanceof UnrestorableWorldError
								? {unrestorable: true as const}
								: {}),
						};
						status.set(failure);
						return failure;
					},
				);
			}
			return pending;
		},
		current: () => pending,
	};
}

/**
 * CONNECT THE WORLD'S OWN WALLET, and sign in with it when the app signs in.
 *
 * Connecting is normally the player's decision because it is a question: WHICH
 * wallet, which account, and do you want this site to see it. A world that
 * brought its own wallet has already answered all three: there is one wallet,
 * it holds one account, it signs without asking, and it exists nowhere but this
 * tab. So the world connects itself, at boot, rather than waiting for the
 * player's first action to do it.
 *
 * THE SIGN-IN IS ASKED FOR HERE because nothing else would ask. The connection
 * takes the app's `targetStep`; where that is `SignedIn`, `ensureConnected()`
 * alone connects the wallet and then waits at `WalletConnected` forever, since
 * the step after it is a SIGNATURE, and in the app that is the "Sign In" button
 * of a connection flow that a world's page does not mount. Here asking is honest
 * rather than a shortcut: the message is origin-scoped, and the wallet that
 * signs it was generated by this world, holds one account, exists in no other
 * tab and auto-approves by declaration (`WalletInfo.autoApproves`). What the
 * signature buys is what it buys online: the local signer this browser plays
 * with, derived from it.
 *
 * `'WalletConnected'` is named for the first step because the target cannot be
 * reached without help; `core/connection/ensure-can-sign.ts` uses the same
 * two-step shape on a `SignedIn` connection, for the different reason that
 * paying only needs a wallet.
 *
 * It throws what the connection throws: whether a failed connect is fatal is
 * the caller's to say (a world, its chain and its deploy are fine without one).
 */
export async function connectTheWorld(
	connection: Pick<
		Context['connection'],
		'ensureConnected' | 'requestSignature' | 'targetStep' | 'subscribe'
	>,
): Promise<void> {
	await connection.ensureConnected('WalletConnected');
	// Not when it is ALREADY signed in: an account signed in earlier in this
	// tab is restored by the connection on landing (`rememberSignedInAccounts`,
	// core/connection/remote), and asking again would throw on that step.
	if (
		connection.targetStep === 'SignedIn' &&
		get(connection).step !== 'SignedIn'
	) {
		await connection.requestSignature();
	}
}
