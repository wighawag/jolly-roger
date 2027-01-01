import type {
	CoreContext,
	TrackedPaymentRail,
	TxObserverDebugState,
} from './types.js';
// The same store the connection hands back below, imported here because the
// permission the app declares has to be known BEFORE the connection is built.
// Aliased so the name the rest of this function uses keeps coming from the
// connection, which is where every other consumer gets it.
import {deployments as deploymentsStore} from '#lib/deployments-store.js';
import {createWalletClient, custom, http} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {
	createDataSecretCache,
	dataSecretOf,
	withForgetOnDisconnect,
} from '#lib/account/data-secret-cache.js';
import {
	writable,
	derived,
	get,
	readable,
	type Readable,
	type Writable,
} from 'svelte/store';
import {createAccountData} from '#lib/account/AccountData.js';
import type {TransactionMetadata} from '#lib/account/AccountData.js';
import {
	accountDataOwner,
	awaitingSignIn,
	createSyncPreference,
	type AccountDataSync,
} from '#lib/account/sync.js';
import {establishRemoteConnection} from '#lib/core/connection/index.js';
import {gasRulesOf} from '#lib/core/connection/gas-rules.js';
import {
	createSignInChoice,
	withSignInChoice,
} from '#lib/core/connection/sign-in-choice.js';
import {
	createPaymentRail,
	payerAddressOf,
} from '#lib/core/connection/remote.js';
import {createBalanceStore} from '#lib/core/connection/balance.js';
import {createGasFeeStore} from '#lib/core/connection/gasFee.js';
import {createRpcHealthStore} from '#lib/core/connection/rpcHealth.js';
import {createOfflineStore} from '#lib/core/connection/offline.js';
import {createClockStore} from '#lib/core/clock/index.js';
import {createDelegationState} from '#lib/onchain/delegation.js';
import {createDelegationCheckStore} from '#lib/ui/delegation/delegation-check.js';
import {
	createPlayKey,
	keepingGivenAccount,
} from '#lib/ui/delegation/play-key.js';
import {createConfirmation} from '#lib/core/ui/confirm/confirmation.js';
import {createTransactionObserver} from '@etherkit/tx-observer';
import {createTabLeaderService} from '#lib/core/tab-leader/index.js';
import {createTrackedWalletClient} from '@etherkit/viem-tx-tracker';
import {
	createTrackedWalletConnector,
	createTransactionObserverConnector,
	createOnchainStateRefreshConnector,
	ownedBySender,
} from '#lib/account/connectors.js';
import {notFoundYetMs} from '#lib/account/not-found-yet.js';
import {createToastConnector} from '#lib/account/toastConnector.js';
import {toasts} from './toasts.js';
import {initBurnerWallet} from '@etherkit/burner-wallet';
import {
	PUBLIC_NODE_URL,
	PUBLIC_CHAIN_INFO_NODE_URL,
	PUBLIC_DEV_NODE_URL,
	PUBLIC_USE_BURNER_WALLET,
	PUBLIC_WALLET_HOST,
	PUBLIC_IMPERSONATE_ADDRESSES,
	PUBLIC_AUTO_ACCOUNT,
	PUBLIC_FAUCET_API,
} from '#lib/kit/env.js';
import {faucetConfigured} from '#lib/core/ui/faucet/index.js';
import {createTopUpFlow} from '#lib/ui/credits/top-up-flow.js';
import type {SignerGrant} from '#lib/ui/delegation/grant.js';
import {burnerOverride, faucet} from '#lib';
import {adoptStoredPlayer, resolveBurnerWallet} from './burner.js';
import {autoAccountDeclaration} from './auto-account.js';
import {pageAddress} from '#lib/core/connection/page-address.js';
import {deviceLinkDeclaration} from './device-link.js';
import {privateLinks} from '#lib/private-links.js';
import {
	createDeviceLink,
	BURNER_STORAGE,
	currentPhrase,
	takeArrival,
	OTHER_PLAYERS,
} from '#lib/core/device-link/index.js';
import {
	createAutoAccount,
	createGuestWallet,
	GUEST_STORAGE,
	GUEST_WALLET,
	isOnWallet,
	resolveAutoAccount,
	withAutoAccount,
	withGuestAskedFor,
	type AutoAccount,
	type GuestWallet,
} from '#lib/core/auto-account/index.js';
import {
	resolveConnectionConfig,
	TARGET_STEP,
} from '#lib/core/connection/mode.js';
import {resolveSignerRpc} from '#lib/core/connection/signer-rpc.js';
import {transportAtPresentTime} from '#lib/core/connection/present-time.js';
import {resolveAppRpcUrl} from '#lib/core/connection/rpc-config.js';
import {
	createNonceCacheStore,
	inactiveNonceCacheStore,
	resolveNonceNodes,
} from '#lib/core/connection/nonce-cache-store.js';
import {
	createChainResetStore,
	inactiveChainResetStore,
} from '#lib/core/connection/chain-reset.js';
import {
	createExecutor,
	memoiseSignerClient,
	type ExecutorStore,
} from '#lib/core/connection/executor.js';
import {createSenderRegistry} from './sender-registry.js';
import {
	walletIdentityOf,
	type TxSource,
} from '#lib/core/connection/tx-source.js';
import type {SenderRegistry} from '#lib/core/connection/senders.js';
import {ensureCanSignAs} from '#lib/core/connection/ensure-can-sign.js';
import {
	nodeNonceReader,
	withNodeNonce,
} from '#lib/core/connection/nonce-cache.js';
import {
	createInFlightLedger,
	ephemeralStorage,
} from '#lib/core/transaction/in-flight-store.js';
import {guardDispatch} from '#lib/core/transaction/dispatch-guard.js';
import {
	currentPageOrigin,
	isSameHostURL,
	resolveURLForThisPage,
} from '#lib/core/env/same-host.js';
import {canonicalURL} from '../../web-config.json';
import {startInFlightTracking} from '#lib/core/transaction/in-flight-tracking.js';
import {createRecordedNonceReader} from '#lib/account/recorded-nonces.js';
import {createAccountCannotSendStore} from '#lib/core/transaction/account-cannot-send-store.js';
import {createErrorDetailsStore} from '#lib/core/transaction/error-details-store.js';
import type {
	AugmentedChainInfo,
	EstablishedConnection,
} from '#lib/core/connection/types.js';
import {createBalanceCheckStore} from '#lib/core/transaction/balance-check-store.js';
import {createNavigationService} from '#lib/core/navigation/index.js';
import {createOverlayRegistry} from '#lib/core/ui/overlay/index.js';
import {
	borrowTabNavigation,
	lendTabNavigation,
	type TabNavigation,
} from './tab.js';
import {
	resolveAppConfig,
	operationScopeAddress,
	delegationRegistryAddress,
	type ResolvedAppConfig,
} from './config.js';
import {startTxObserverLoop} from '#lib/core/tx-observer/index.js';
import type {PollingStatus} from '#lib/core/connection/polling-store.js';
import {parseImpersonateAddresses} from '#lib/dev-accounts.js';

/**
 * What `core.ts` hands the app's half, and what it expects back.
 *
 * THIS IS WHAT CORE HAS, NOT WHAT THIS DEMO USES, and the difference is the
 * whole point. It listed the greeting demo's four needs once, and every
 * descendant then had to edit it: one had to REMOVE `maxMessages` (its
 * `config.ts` has no such field, so it was a type error rather than a
 * widening), one renamed it and added five members, one added nine. Three out
 * of three edited the block, in both directions, so it conflicted on every
 * single alignment.
 *
 * A descendant should PICK from this list, never edit it. If something core
 * builds is missing here, adding it is a one-line change that costs nothing;
 * if a member is unused by an app, ignoring it costs nothing either.
 *
 * The one genuinely per-app value is chain-derived configuration, and it is
 * passed as the WHOLE resolved object (`appConfig`) rather than as a field of
 * it. `ResolvedAppConfig` is defined in `./config.ts`, which every fork rewrites
 * anyway, so the fork changes the file it was already changing and this seam
 * stays byte-identical.
 */
export type CoreServices = {
	/** The chain connection, and how far the app has authenticated to it. */
	connection: CoreContext['connection'];
	publicClient: CoreContext['publicClient'];
	deployments: CoreContext['deployments'];
	/** The authenticated account, as the connection reports it. */
	account: CoreContext['account'];
	accountData: CoreContext['accountData'];
	/**
	 * Sends from the authenticated account, with a wallet prompt. Prefer it over
	 * `walletClient`: it resolves the `from` address and the client together.
	 */
	accountExecutor: CoreContext['accountExecutor'];
	/** Already guarded by the in-flight ledger, so any send records itself. */
	walletClient: CoreContext['walletClient'];
	/** Gas held by the account that pays. */
	accountBalance: CoreContext['accountBalance'];
	/** Whether that account can cover a given call at current gas. */
	balanceCheck: CoreContext['balanceCheck'];
	/** The account players are given, where they are (`PUBLIC_AUTO_ACCOUNT`). */
	autoAccount: CoreContext['autoAccount'];
	/** Where a failed transaction's full error text goes, for the details view. */
	errorDetails: CoreContext['errorDetails'];
	txObserver: CoreContext['txObserver'];
	clock: CoreContext['clock'];
	/**
	 * Chain reads only run while this is truthy, or always when it is undefined.
	 * The app must thread it into anything that polls, or its reads will run with
	 * no RPC to run against.
	 */
	chainFetchGate: Readable<boolean> | undefined;
	/** Whether the chain is readable right now, as a store the UI can gate on. */
	canReadChain: CoreContext['canReadChain'];
	/** Whether the app has an RPC of its own, or reads only through the wallet. */
	hasAppRpc: boolean;
	/**
	 * The app's own world, or a world beside it (see `CoreContext.ownWorld`): an
	 * app builds the services it keeps per account outside the chain (push
	 * notifications, messaging) for its own world only.
	 */
	ownWorld: boolean;
	/**
	 * Chain-derived configuration, exactly as `./config.ts` resolved it.
	 *
	 * The whole object rather than a chosen field, so an app that adds one reads
	 * it here without this type changing. See the note above.
	 */
	appConfig: ResolvedAppConfig;
};

/**
 * What the app's half contributes to the context.
 *
 * SPREAD into the context literal as-is, which is the point: an app that adds
 * members of its own returns them here and never edits this file. Two
 * descendants already need that (`mandalas` adds a purchase flow,
 * `template-commit-reveal` adds the game and its renderer), and under the old
 * single-function context each of them had to insert into the middle of the
 * literal, which is where several of the recorded conflicts landed.
 *
 * The one named member is the one CORE consumes: `onchainState` feeds the
 * refresh connector, the RPC-health inputs and `refreshChainData`. Anything
 * beyond it core neither sees nor cares about.
 *
 * WHAT CORE NEEDS, NOT WHAT THE APP HAS. `onchainState` is typed as the two
 * things core does with it rather than as the app's own store, so this file
 * names no app type and a descendant whose chain reads are not the greeting
 * demo's compiles it unedited. The app's members keep their full types anyway:
 * the context is `CoreContext` plus whatever the app returns (see
 * `createCoreContext`), and `Context` reads them from the app's module through
 * the `#app-specific` import (see web/package.json and `./types.ts`). A store that
 * falls short of this is a compile error where the app is handed to core.
 */
export type AppContext = {
	onchainState: {
		/** Re-read now: a transaction of ours landed, or the user asked. */
		update: () => Promise<unknown>;
		/** Whether the last read reached the chain, for the RPC-health banner. */
		status: Readable<PollingStatus>;
	};
	/**
	 * The app's own IO, begun when the context starts and torn down with it.
	 * Returns its teardown, like every other `start` here.
	 *
	 * Optional because this app has none: its chain reads are driven by core's
	 * refresh wiring. An app with a loop of its own (a game stepping epochs, a
	 * feed polling) needs somewhere to put it that is not core, and without this
	 * it would have to reach into core's lifecycle to get it.
	 */
	start?: () => () => void;
};

/**
 * Generic over the app's own shape, so a descendant returning MORE than
 * `AppContext` keeps those extra members typed all the way into the context
 * rather than having them widened away at the seam.
 */
export type AppFactory<App extends AppContext = AppContext> = (
	core: CoreServices,
) => App;

/**
 * THE COMPOSITION IS A SEQUENCE OF BUILDERS, AND EACH ONE NAMES WHAT IT NEEDS.
 *
 * This used to be one 570-line function. The problem was never its length: it
 * was that the ORDER was load-bearing and invisible. Blocks had to sit above or
 * below the app half depending on what they consumed, that constraint lived
 * only in prose, and a merge that reordered them compiled perfectly and broke at
 * runtime. One did: `a41dcb8` took main's reordering and had to place this
 * branch's blocks against it by reading every comment in the file.
 *
 * Each builder below takes what it consumes as parameters, so the order is now
 * checked. Move a call above something it needs and it is a type error at the
 * call site, in this file, rather than an `undefined` capture discovered later.
 *
 * WHAT A DESCENDANT DOES: adds a builder of its own and one call, instead of
 * inserting into the middle of a long sequence. `with/local-signer` adds five
 * members this way (signerAddress, delegation, confirmation, topUp,
 * delegationCheck) and its diff against this file becomes additive.
 */

/**
 * WHAT THE APP ASKS FOR, separated from WHO ANSWERS IT.
 *
 * The request is how this app AUTHENTICATES - how far the connection goes, and
 * which mechanisms are on offer. That is the app's own configuration and is the
 * same whatever chain it is pointed at (see core/connection/mode).
 */
export type ConnectionRequest = Parameters<typeof establishRemoteConnection>[0];

/**
 * WHO ANSWERS IT: the world.
 *
 * `establishRemoteConnection` is one implementation and the default, and for a
 * long time it was hard-wired here. It is a parameter because a WORLD is a
 * context: an app that offers a second chain - a different network, or an
 * execution-only node running in the tab - has to replace everything that
 * describes the world, and `EstablishedConnection` is precisely that list. Note
 * `deployments` is part of it: a second world has its own contracts at its own
 * addresses, so a factory that returned this app's deployment records for
 * somebody else's chain would be lying about both.
 *
 * It takes the request rather than replacing it, so a world chooses the CHAIN
 * and never the authentication: `TARGET_STEP` stays the one line that decides
 * whether a signer exists, on every world the app can offer.
 */
export type ConnectionFactory = (
	request: ConnectionRequest,
) => EstablishedConnection;

/** What the wallet kept by this browser is called, where one is offered. */
const BURNER_NAME = 'Burner Wallet';

/** The chain connection. Needs only configuration, so it is first. */
function buildConnection(params: {
	establishConnection: ConnectionFactory;
	/** Already resolved against the page. See core/env/same-host. */
	nodeURL: string | undefined;
	/** Already resolved against the page. See core/env/same-host. */
	chainInfoNodeURL: string | undefined;
	targetStep: ReturnType<typeof resolveConnectionConfig>['targetStep'];
	walletHost: ReturnType<typeof resolveConnectionConfig>['walletHost'];
	walletOnly: ReturnType<typeof resolveConnectionConfig>['walletOnly'];
	/** The guest's, where players may be one (core/auto-account/guest.ts). */
	ownWallet: GuestWallet['handle'] | undefined;
}) {
	const {
		ownWallet,
		establishConnection,
		targetStep,
		walletHost,
		walletOnly,
		nodeURL,
		chainInfoNodeURL,
	} = params;

	/**
	 * Whether this app has a local signer at all.
	 *
	 * The one predicate everything downstream uses. Deliberately NOT "is
	 * PUBLIC_WALLET_HOST set": a wallet-only sign-in has no host and still
	 * derives a signer, so testing the host would get it wrong.
	 */
	const hasLocalSigner = targetStep === 'SignedIn';

	// ----------------------------------------------------------------------------
	// CONNECTION
	// ----------------------------------------------------------------------------

	const {
		connection: rawConnection,
		signer,
		chainInfo,
		walletClient: rawWalletClient,
		publicClient,
		account,
		deployments,
		walletPrompts,
		// WHERE THE CHAIN THIS CONNECTION IS ON ACTUALLY IS, which is not always
		// where the app's configuration says. The url below is offered TO the
		// factory; a world that connected to a different chain does not take it,
		// and everything that broadcasts has to follow the connection rather than
		// the app. See `EstablishedConnection.nodeURL`.
		nodeURL: connectionNodeURL,
		forceRpcFailure,
	} = establishConnection({
		nodeURL,
		targetStep,
		walletHost,
		walletOnly,
		// WHAT THIS APP ASKS FOR, declared where the user can still say no: the
		// authority to act in their name at one contract on one chain, and nowhere
		// else. The pair is the same one the chain read and every writer use, from
		// the same place (see context/config's delegationRegistryAddress).
		//
		// OPTIONAL, deliberately. Required would make a refusal a wall at the door
		// for something the user cannot evaluate yet; optional keeps the app
		// browsable read-only and turns a refusal into a remedy the app offers at
		// the moment it actually needs the authorisation (see the `re-authorise`
		// route in ui/delegation/registration). A game that genuinely cannot
		// function read-only is the case for setting `required: true`.
		permissions: [
			{
				type: 'delegation',
				required: false,
				chainId: deploymentsStore.get().chain.id,
				contract: delegationRegistryAddress(deploymentsStore.get()),
			},
		],
		ownWallet,
		website: canonicalURL,
		// The RPC url handed to the WALLET, which is not necessarily the one the
		// app uses. Without it the exported chain info carries an empty rpc list
		// (rocketh does not bake a public endpoint into chain info), and a wallet
		// that does not already know the chain cannot be told how to reach it:
		// wallet_switchEthereumChain fails with "Unrecognized chain ID" and there
		// is nothing to fall back to wallet_addEthereumChain with.
		//
		// Deliberately NOT defaulted to PUBLIC_NODE_URL: that one may be a private
		// or key-bearing endpoint, and this value is handed to every user's wallet.
		chainInfoNodeURL,
	});

	// The payment rail: a SECOND connection, used only to buy credits, built here
	// rather than by establishRemoteConnection because wanting one is this app's
	// decision and not a property of how it authenticates. A variant that sells
	// nothing simply never calls this and never pays for the second connection.
	//
	// Given the same chainInfo the app connection was built from, so the payer's
	// wallet is told about the chain exactly as the player's was, including the
	// wallet-facing RPC override.
	// THE RESOLVED URL, NOT THE RAW ENV VALUE, and this line merged cleanly
	// while being wrong: main made service urls follow the page's host and this
	// branch's payment rail was added afterwards, so nothing conflicted. A rail
	// left on `PUBLIC_NODE_URL` would reach for `localhost` from a phone, i.e.
	// the phone, and only when the user tried to PAY.
	// THE CONNECTION'S URL, not the app's, for the same reason the signer's
	// transport uses it: a rail pointed at the app's node while the connection is
	// on a chain in the tab would pay on a chain the player is not playing on.
	const rawPayment = createPaymentRail(chainInfo, {
		nodeURL: connectionNodeURL,
	});

	// "DO NOT ASK AGAIN ON THIS DEVICE": whether a sign-in is kept, said on
	// every call that can complete one (see core/connection/sign-in-choice). Only
	// where the app signs in; one that stops at a connected wallet stores no
	// sign-in at all.
	const signInChoice = hasLocalSigner
		? createSignInChoice(
				typeof localStorage !== 'undefined' ? localStorage : undefined,
			)
		: undefined;
	const choosingConnection = signInChoice
		? withSignInChoice(rawConnection, signInChoice)
		: rawConnection;
	// The data secrets of the accounts signed in during this tab's life, in
	// memory only, kept across a Cancel and a switch and forgotten on an
	// explicit disconnect (see account/data-secret-cache): what opens the data
	// of an account that is not the connected one, to file a transaction it
	// sent.
	const dataSecrets = createDataSecretCache(choosingConnection);
	const connection = withForgetOnDisconnect(choosingConnection, dataSecrets);

	return {
		connection,
		dataSecrets,
		signInChoice,
		signer,
		chainInfo,
		connectionNodeURL,
		rawPayment,
		hasLocalSigner,
		// Defaulted HERE as well as in the remote factory, because a world is
		// free to build an `EstablishedConnection` by hand and omitting this
		// must mean "it prompts" rather than "it does not".
		walletPrompts: walletPrompts ?? true,
		rawWalletClient,
		publicClient,
		account,
		deployments,
		forceRpcFailure,
	};
}

/** Chain-derived configuration, the clock, and per-account storage. */
function buildChainConfig(params: {
	targetStep: Parameters<typeof buildConnection>[0]['targetStep'];
	walletOnly: Parameters<typeof buildConnection>[0]['walletOnly'];
	fatal: Writable<string | undefined>;
	deployments: ReturnType<typeof buildConnection>['deployments'];
	connection: ReturnType<typeof buildConnection>['connection'];
	account: ReturnType<typeof buildConnection>['account'];
	/**
	 * THE CONNECTION'S OWN URL, already resolved against the page (see
	 * core/env/same-host), and undefined for a world reachable only through its
	 * provider.
	 *
	 * NOT the app's `PUBLIC_NODE_URL` any more, and the difference is the whole
	 * point: both values it feeds (where the local signer BROADCASTS, and which
	 * node the ledger compares a nonce against) are questions about the chain
	 * the connection is on. See `EstablishedConnection.nodeURL`.
	 */
	nodeURL: string | undefined;
	/** Configured in the same-host notation, and no page yet (SSR, prerender). */
	nodeURLAwaitsPage: boolean;
	/** The account data's sync service, when the composition root has one. */
	accountDataSync: AccountDataSync | undefined;
	/** The data secrets signed in during this tab's life (account/data-secret-cache). */
	dataSecrets: ReturnType<typeof buildConnection>['dataSecrets'];
	/** The same, for the node a nonce may be CHECKED against and no more. */
	devNodeURL: string | undefined;
}) {
	const {
		dataSecrets,
		deployments,
		connection,
		account,
		targetStep,
		walletOnly,
		fatal,
		nodeURL,
		nodeURLAwaitsPage,
		accountDataSync,
		devNodeURL,
	} = params;

	// ----------------------------------------------------------------------------
	// CHAIN CONFIGURATION
	// ----------------------------------------------------------------------------

	// Resolve chain-specific configuration (finality, block time, intervals)
	// from the chain's optional properties + defaults.
	//
	// Kept WHOLE as well as destructured: core uses two of its fields, and the
	// app's half is handed the entire object (see CoreServices), so a fork that
	// adds a field to `config.ts` reads it without touching this file.
	const chain = deployments.get().chain as AugmentedChainInfo;
	const appConfig = resolveAppConfig(chain);
	// `credits` is this branch's: the top-up flow prices them. `maxMessages` is
	// no longer pulled apart here, because the app's half is handed the whole
	// resolved object (see CoreServices).
	const {finality, txObserverProcessInterval, credits} = appConfig;

	// A local signer broadcasts raw transactions. It prefers a real node RPC
	// (PUBLIC_NODE_URL or an rpcUrl configured on the chain), and REQUIRES one
	// under hosted sign-in, where the account may have no wallet to fall back to.
	// Missing is recorded as fatal and surfaced by the init-error screen; the
	// resolved url also drives the signer client's transport below.
	// `nodeURL` rather than PUBLIC_NODE_URL since main's same-host change: a
	// value like `//:8545` follows the host the page was served from, and the
	// SIGNER's broadcast endpoint needs that more than anything else here -
	// this is where transactions go, and from a phone on the LAN `localhost`
	// is the phone.
	const signerRpc = resolveSignerRpc(
		{targetStep, walletOnly},
		nodeURL,
		chain.rpcUrls?.default?.http,
		import.meta.env.DEV,
		{awaitingPage: nodeURLAwaitsPage},
	);
	if (!signerRpc.ok) {
		fatal.set(signerRpc.error);
	}
	const signerRpcUrl = signerRpc.ok ? signerRpc.rpcUrl : undefined;

	// The app's own RPC url, when it has one. The nonces of the
	// account's sends, the nonce-cache check and the in-flight ledger all need the
	// url rather than the yes/no: they ask a node the app trusts, not the wallet.
	//
	// NOT `signerRpcUrl` above, even though today they resolve to the same string.
	// That one answers "where does the local signer BROADCAST", and it is
	// deliberately undefined when the resolution failed; this one answers "which
	// node does the app read from". Collapsing them would tie a read the ledger
	// depends on to a fatal condition about sending.
	const appRpcUrl = resolveAppRpcUrl(nodeURL, chain.rpcUrls?.default?.http);

	// Which node, if any, sends take their nonce from and the stale-nonce check
	// compares the wallet with. Both undefined off a local dev chain.
	const nonceNodes = resolveNonceNodes({
		browser: typeof window !== 'undefined',
		appRpcUrl,
		devNodeUrl: devNodeURL,
		chainId: chain.id,
	});

	// Whether the app has an RPC of its own (PUBLIC_NODE_URL or a chain rpcUrl).
	// When it does not, the app can only reach the chain via the connected wallet,
	// so chain-data fetching must wait until the wallet is connected (otherwise it
	// would fail and look like a broken RPC). Exposed so the UI can explain this.
	const hasAppRpc = !!appRpcUrl;

	// Whether the app can read the chain right now: it has its own RPC, or the
	// wallet is connected (and supplies one). Always a boolean, so UI can gate
	// fetches and show a "connect to load" state instead of firing calls that
	// would fail and look like a broken RPC. See also chainFetchGate below.
	const canReadChain = derived(
		connection,
		($c) => hasAppRpc || connection.isTargetStepReached($c),
	);

	// Gate for chain reads (onchain state, gas). With an app RPC, fetch
	// unconditionally. Without one, only fetch once the wallet is connected (its
	// provider then supplies the RPC), so we do not fire calls that would fail and
	// look like a broken RPC while disconnected.
	const chainFetchGate = hasAppRpc ? undefined : canReadChain;

	// Reactive clock store that updates every second for smooth "time ago" displays
	const clock = createClockStore();

	// Built here rather than further down, because the in-flight ledger below
	// reconciles against the operations it holds, and the wallet client is guarded
	// by that ledger. Ordering the three by what they need keeps every reference
	// forward-free.
	// THE ACCOUNT DATA IS A SIGNED-IN ACCOUNT'S where the app signs in (see
	// account/sync): no store before the sign-in, its local storage encrypted
	// with a key from the data secret after. SYNCING IT, when the composition
	// root handed a service: a signed-in account is then keyed by its data
	// secret too, unless the user turned sync off on this device. An app that
	// stops at a connected wallet keys it by the address, in the clear, as ever.
	const syncPreference = createSyncPreference(
		typeof localStorage !== 'undefined' ? localStorage : undefined,
	);
	const accountDataSyncControl = {
		available: accountDataSync !== undefined,
		enabled: syncPreference.enabled,
		setEnabled: syncPreference.set,
	};

	const requireSignIn = targetStep === 'SignedIn';
	const accountAwaitingSignIn = awaitingSignIn({
		account,
		connection,
		requireSignIn,
	});
	const accountData = createAccountData({
		accountStore: accountDataOwner({
			account,
			connection,
			enabled: syncPreference.enabled,
			syncAvailable: accountDataSync !== undefined,
			requireSignIn,
		}),
		// The connected account's secret while it is signed in, and otherwise one
		// kept from earlier in this tab's life (account/data-secret-cache).
		dataSecretOf: (address) => dataSecretOf(connection, dataSecrets, address),
		// An account that is not the connected one, to file a transaction it
		// sent: where the app signs in, its data is a signed-in account's (./sync:
		// "before sign-in there is no store at all"), so it is opened only with
		// its data secret: the connection's, or one kept since it was signed in
		// during this tab's life. Otherwise the filing fails and the in-flight
		// ledger keeps the hash.
		detachedOwner: (address) =>
			requireSignIn && !dataSecretOf(connection, dataSecrets, address)
				? undefined
				: {account: address},
		awaitingSignIn: accountAwaitingSignIn,
		sync: accountDataSync,
		deployments: deployments.get(),
		clock,
		scopeAddress: operationScopeAddress(deployments.get()),
	});

	return {
		chain,
		appConfig,
		credits,
		signerRpcUrl,
		finality,
		txObserverProcessInterval,
		appRpcUrl,
		nonceNodes,
		hasAppRpc,
		canReadChain,
		chainFetchGate,
		clock,
		accountData,
		accountAwaitingSignIn,
		accountDataSyncControl,
	};
}

/** The durable record of sends the app has not seen the fate of. */
function buildInFlight(params: {
	chain: ReturnType<typeof buildChainConfig>['chain'];
	clock: ReturnType<typeof buildChainConfig>['clock'];
	appRpcUrl: ReturnType<typeof buildChainConfig>['appRpcUrl'];
	accountData: ReturnType<typeof buildChainConfig>['accountData'];
	accountAwaitingSignIn: ReturnType<
		typeof buildChainConfig
	>['accountAwaitingSignIn'];
	publicClient: ReturnType<typeof buildConnection>['publicClient'];
	account: ReturnType<typeof buildConnection>['account'];
	deployments: ReturnType<typeof buildConnection>['deployments'];
}) {
	const {
		chain,
		clock,
		appRpcUrl,
		accountData,
		accountAwaitingSignIn,
		publicClient,
		account,
		deployments,
	} = params;

	// ----------------------------------------------------------------------------
	// IN-FLIGHT TRANSACTION REQUESTS
	// ----------------------------------------------------------------------------

	// Durable records of transactions handed to the wallet whose fate the app has
	// not seen. See core/transaction/in-flight: an operation is otherwise recorded
	// only on `transaction:broadcasted`, so a reload between dispatching
	// eth_sendTransaction and receiving the hash leaves the app believing nothing
	// happened while it may already be in the mempool. ADR-0004 (`work` branch).
	const inFlight = createInFlightLedger({
		// No storage off-browser, and nothing to record there either: the context is
		// constructed during SSR / prerender too (ADR-0002). A ledger over a
		// throwaway Map is inert rather than absent, so nothing has to null-check it.
		storage:
			typeof localStorage !== 'undefined' ? localStorage : ephemeralStorage(),
		chainId: chain.id,
		// A chain id is not identity: a restarted dev node returns as the same id
		// with a different history, and these records are reconciled BY NONCE.
		// AccountData's own key has always been scoped this way.
		genesisHash: chain.genesisHash,
		now: () => clock.now(),
		// The app's own RPC when it has one, and the wallet's provider otherwise.
		// The order is deliberate: `nonce-cache.ts` documents at length that a
		// wallet's own nonce is exactly what cannot be trusted here.
		readNodeNonce: appRpcUrl
			? (address) => nodeNonceReader(appRpcUrl, address)()
			: async (address) => {
					try {
						return await publicClient.getTransactionCount({
							address,
							blockTag: 'pending',
						});
					} catch {
						return undefined;
					}
				},
		recordedNonces: createRecordedNonceReader({
			accountData,
			account,
			awaitingSignIn: accountAwaitingSignIn,
			// So a record can be reconciled against the account IT names, rather
			// than only the one that happens to be connected. On a reload with a
			// locked wallet there is no connected account at all, which is exactly
			// when this has to work.
			deployments: deployments.get(),
			scopeAddress: operationScopeAddress(deployments.get()),
		}),
	});

	return {inFlight};
}

/** The tracked, dispatch-guarded wallet client. AFTER the ledger it guards. */
function buildWalletClient(params: {
	rawPayment: ReturnType<typeof buildConnection>['rawPayment'];
	clock: ReturnType<typeof buildChainConfig>['clock'];
	connection: ReturnType<typeof buildConnection>['connection'];
	walletPrompts: ReturnType<typeof buildConnection>['walletPrompts'];
	rawWalletClient: ReturnType<typeof buildConnection>['rawWalletClient'];
	publicClient: ReturnType<typeof buildConnection>['publicClient'];
	inFlight: ReturnType<typeof buildInFlight>['inFlight'];
	nonceNodeUrl: ReturnType<typeof buildChainConfig>['nonceNodes']['sendUrl'];
}) {
	const {
		clock,
		connection,
		walletPrompts,
		rawWalletClient,
		publicClient,
		inFlight,
		rawPayment,
		nonceNodeUrl,
	} = params;

	// ----------------------------------------------------------------------------
	// TRACKED WALLET CLIENT
	// ----------------------------------------------------------------------------

	// Wrap the raw wallet client with tracking capabilities
	// This is exposed as `walletClient` for drop-in compatibility
	// Use `walletClient.walletClient` to access the underlying viem WalletClient if needed
	//
	// ONE BUILDER PER ROUTE, AND THAT IS WHY THERE ARE THREE OF THEM BELOW.
	//
	// `source` is a BUILDER option, so every client a builder makes carries the
	// same one. This app sends from three places (the app wallet, the payment
	// rail, the local signer), and it used to make all three from a single
	// builder, which after `source` arrived would have stamped `route: 'account'`
	// on all of them. That is WORSE than leaving them unstamped: `selectSender`
	// trusts the route, so a stuck rail payment would be routed with total
	// confidence to the account executor, and the recovery would ask the user's
	// identity wallet to sign for the payer's address. Unstamped at least falls
	// back to matching an address among ready executors.
	//
	// `test/tracked-clients-declare-source.test.ts` counts CLIENTS against
	// builders for exactly this reason, so the split is enforced rather than
	// remembered. (Its counter is a deliberately crude text scan, so this comment
	// says "clients" rather than spelling the call it looks for.)
	//
	// A THUNK, NOT A VALUE, on both WALLET routes, and read at each broadcast
	// rather than here. These clients are built once and live for the session,
	// while the wallets behind them do not: the user can connect a different one,
	// or switch account inside the one they have, between now and any given send.
	// A source captured at construction would name the wallet that happened to be
	// connected at page load, which is precisely the transaction-to-wallet mapping
	// this exists to get right. The signer is the exception and says why at its
	// own builder. See core/connection/tx-source.
	const accountTrackerBuilder = createTrackedWalletClient<
		TransactionMetadata,
		TxSource
	>({
		populateMetadata: true,
		clock: () => clock.now(),
		source: () => ({
			route: 'account',
			wallet: walletIdentityOf(get(connection)),
		}),
	});

	// THE RAIL'S OWN CONNECTION, not the app's, and reading the app's here would
	// be the same bug as sharing one builder: the payer is a wallet chosen per
	// payment on a SECOND connection, and is routinely not the wallet the user is
	// signed in with. Recording the app's wallet against a rail payment would send
	// the recovery to the wrong wallet while looking entirely correct.
	const railTrackerBuilder = createTrackedWalletClient<
		TransactionMetadata,
		TxSource
	>({
		populateMetadata: true,
		clock: () => clock.now(),
		source: () => ({
			route: 'rail',
			wallet: walletIdentityOf(get(rawPayment.connection)),
		}),
	});

	// A PLAIN VALUE, and the only one of the three that can be. There is no wallet
	// to name, and `memoiseSignerClient` binds one client OBJECT per private key,
	// so a client built here can never outlive the key it signs with the way the
	// wallet clients outlive the wallets behind them. A thunk would have nothing
	// to read.
	const signerTrackerBuilder = createTrackedWalletClient<
		TransactionMetadata,
		TxSource
	>({
		populateMetadata: true,
		clock: () => clock.now(),
		source: {route: 'signer'},
	});
	// GUARDED HERE so every send through it records itself before dispatch: the
	// account executor below is handed this client, and so is anything using
	// `context.walletClient` directly.
	//
	// NOT the only one on this branch. This app builds a SECOND tracked client for
	// the local signer (`buildSignerClient` below), which is a different object and
	// therefore needs its own guard. Nothing can do that on its behalf, so the two
	// call sites are deliberately written to look alike.
	//
	// They differ in one word, and it is the one the user sees. The signer's passes
	// a literal `{prompts: false}`, because it signs with a key the app already
	// holds and nobody is waiting on anything.
	//
	// THIS ONE IS THE WORLD'S ANSWER RATHER THAN A CONSTANT, which is what this
	// node adds to that pair and the reason the word is a variable here and a
	// literal there. For the app's own remote chain it is a wallet the user
	// installed, so it prompts, and "Wallet Action Required" is a true instruction.
	// A world that generated its own wallet - an embedded chain signs with a key it
	// made and the player never sees a dialog - says false, and then "your wallet
	// will ask you to confirm" is a sentence about nothing. So the local signer's
	// silence is a property of the KEY and this client's is a property of the
	// WORLD, and the two must not be collapsed into one flag.
	//
	// THE NONCE COMES FROM THE NODE on a local dev chain, where the wallet's own
	// count may predate a restart (see `withNodeNonce`). This client only: a local
	// signer has no wallet to remember anything, and a payer's count is its own
	// wallet's to give.
	const walletClient = guardDispatch(
		accountTrackerBuilder.using(
			rawWalletClient,
			nonceNodeUrl ? withNodeNonce(publicClient, nonceNodeUrl) : publicClient,
		),
		inFlight,
		{prompts: walletPrompts},
	);

	// THE THIRD CLIENT THAT SENDS, AND THE ONE THAT MOVES REAL MONEY.
	//
	// The payment rail carries a wallet client of its own, built by
	// `createPaymentRail` from a SECOND connection with its own payer. It is a
	// different OBJECT from the app wallet client and from the signer client, so
	// wrapping those two leaves this one uncovered, and it is the only one whose
	// transactions the user paid for on purpose.
	//
	// BOTH WRAPPERS, and for a long time it had only the guard. That split was the
	// worst of the three outcomes available: the silent key's every move was
	// listed, and the one transaction the user consciously paid real money for was
	// not. Guarding and tracking answer two different questions and both have to be
	// answered here - the guard asks "was this request lost", tracking asks "what
	// did the user do" - and the rail is the client where forgetting either is
	// most expensive.
	//
	// GUARDED, because the window is the same as everywhere else: the tab can die
	// between the wallet returning a signature and the hash coming back, and a
	// purchase lost there is one the app has no record of and cannot reconcile.
	// That it needs a human at a wallet makes the window LONGER than the signer's,
	// not shorter.
	//
	// TRACKED, so the purchase becomes an operation in account data like every
	// other transaction. Without it a purchase is invisible to everything built on
	// that ledger: it is missing from the transaction list, and, worse, a reload
	// while it is in flight leaves the app with nothing to read, so a descendant
	// selling something has no way to know a purchase is already under way and
	// lets the user pay for it a second time. The alternative that suggests itself
	// there - remembering the purchase in local storage - is a second copy of
	// exactly what the operations ledger exists to hold.
	//
	// PROMPTS, unwritten because it is the default, and true here for the same
	// reason it is true of the app wallet client: a human at a wallet has to
	// answer. Only the signer's client is silent.
	//
	// THE RAIL'S OWN PUBLIC CLIENT, not the app's, and this one is not a nicety.
	// The tracker RESOLVES THE NONCE and injects it, reading `pending` from the
	// public client it was given. The nonce it needs is the PAYER's, and the payer
	// is reachable through the payment connection's provider - their own wallet's
	// node, which is the only one that has seen their pending transactions. Asking
	// the app's node for it would answer from a node the payer never sent through,
	// which is a stale count, a colliding nonce and a purchase that replaces or is
	// replaced by something else. The two chains agreeing would not make the app's
	// client right, and they need not even agree: the payer connects their own
	// wallet, wherever it happens to be pointed.
	//
	// Wrapped here rather than inside `createPaymentRail`, because the ledger and
	// the tracker are this app's and the rail is a core building block that must
	// not reach for either. Same reason the app wallet client is wrapped at its
	// call site. `PaymentRail` therefore stays a rail of plain viem clients, and
	// what the app holds is a `TrackedPaymentRail` (see ./types).
	const payment: TrackedPaymentRail = {
		...rawPayment,
		walletClient: guardDispatch(
			railTrackerBuilder.using(
				rawPayment.walletClient,
				rawPayment.publicClient,
			),
			inFlight,
		),
	};

	return {walletClient, payment, signerTrackerBuilder};
}

/** Who signs, what watches the result, and the connectors that file it. */
function buildExecution(params: {
	signer: ReturnType<typeof buildConnection>['signer'];
	account: ReturnType<typeof buildConnection>['account'];
	deployments: ReturnType<typeof buildConnection>['deployments'];
	publicClient: ReturnType<typeof buildConnection>['publicClient'];
	signerRpcUrl: ReturnType<typeof buildChainConfig>['signerRpcUrl'];
	chainFetchGate: ReturnType<typeof buildChainConfig>['chainFetchGate'];
	signerTrackerBuilder: ReturnType<
		typeof buildWalletClient
	>['signerTrackerBuilder'];
	connection: ReturnType<typeof buildConnection>['connection'];
	walletClient: ReturnType<typeof buildWalletClient>['walletClient'];
	payment: ReturnType<typeof buildWalletClient>['payment'];
	accountData: ReturnType<typeof buildChainConfig>['accountData'];
	chain: ReturnType<typeof buildChainConfig>['chain'];
	finality: ReturnType<typeof buildChainConfig>['finality'];
	inFlight: ReturnType<typeof buildInFlight>['inFlight'];
}) {
	const {
		connection,
		walletClient,
		payment,
		accountData,
		chain,
		finality,
		inFlight,
		signer,
		account,
		deployments,
		publicClient,
		signerRpcUrl,
		chainFetchGate,
		signerTrackerBuilder,
	} = params;

	// ----------------------------------------------------------------------------
	// TRANSACTION EXECUTOR
	// ----------------------------------------------------------------------------
	// Named for WHOSE KEY SIGNS. Call sites use this instead of the wallet client
	// plus account address, so the `from` address, the account argument and the
	// client can never disagree about who is paying.
	//
	// TRANSACTION EXECUTORS
	//
	// TWO of them, named for WHO SIGNS, and call sites pick by intent. There is no
	// mode and no default: "which account is this transaction from" is a property
	// of what the transaction DOES, not of how the app is configured.
	//
	// - `accountExecutor`: the account the user authenticated as. Prompts. Use it
	//   for anything only the account may do, or that moves the user's own money
	//   (getting an asset out of an app, say).
	// - `signerExecutor`: the local signer, derived at sign-in. Silent, and free
	//   of the user's attention. Use it for whatever the app does on the user's
	//   behalf, which for a game is every move.
	//
	// Both always exist. The signer one simply never reaches `ready` when the app
	// does not sign in, so a call site handles that the same way it already
	// handles "not connected yet" - no optional stores, no branching on config.
	//
	// The signer client is built HERE (not inside the executor) because this is
	// where its concrete pieces live: the chain from deployments, the node RPC
	// URL, and the same tracker config as `walletClient` (so signer transactions
	// get identical metadata/observation wiring). The executor only sees the
	// finished tracked client, keeping it free of construction concerns.
	//
	// MEMOISED across both executors, and that matters for correctness rather
	// than for cost: without it the two would hold DIFFERENT client objects for
	// the same signer, and the tracking connector, which identifies clients by
	// reference, would listen to only one of them. See memoiseSignerClient.
	//
	// GUARDED INSIDE THE MEMOISATION, which is the whole subtlety of this call
	// site. `guardDispatch` returns a WRAPPER, so guarding the result of
	// `buildSignerClient` at each use would hand out a fresh object per call and
	// recreate the very bug the memoisation exists to prevent: tracking identifies
	// clients by reference, so the extra object is one nobody listens to, and its
	// transactions silently stop being reported. Guarding in here keeps one private
	// key mapped to one client OBJECT, which is already guarded.
	//
	// Worth guarding even with no wallet in the loop. The danger window is smaller,
	// since the app signs locally and no human has to answer, but it is not empty:
	// the tab can still die between `eth_sendRawTransaction` leaving and the hash
	// coming back, and that is exactly the case core/transaction exists for.
	//
	// AND GUARDED SILENTLY, `{prompts: false}`, which is the one difference from
	// the wallet client's call site. Guarding is about the RECORD; prompting is
	// about the USER, and this is the client where those two stop coinciding. The
	// app holds this key, so a send here opens no dialog and leaves nobody waiting,
	// and "Wallet Action Required" would be an instruction the user cannot act on
	// about a wallet that was never asked. In a game loop it is worse than useless:
	// it appears and vanishes several times a minute, too fast to read, and teaches
	// the user to ignore the modal for the sends that DO need them.
	//
	// The record is untouched by this, deliberately. The send still counts toward
	// `dispatching`, still arms the unload guard and still lights the sending
	// indicator, because a transaction nobody was asked about is exactly as losable
	// as one a wallet is holding. See core/transaction/dispatch-guard.
	const buildSignerClient = memoiseSignerClient((privateKey) => {
		const account = privateKeyToAccount(privateKey);
		const raw = createWalletClient({
			account,
			chain: deployments.get().chain,
			// Broadcast over the resolved node RPC (PUBLIC_NODE_URL or a chain
			// rpcUrl) when there is one. Hosted sign-in guarantees it (see
			// resolveSignerRpc above, which makes its absence fatal); under
			// wallet-only sign-in every account has a wallet, so the connection
			// provider is a real fallback rather than a hopeful one.
			//
			// As of now where the chain makes blocks on demand, like every other
			// client: a send without gas is estimated through it.
			transport: transportAtPresentTime(
				signerRpcUrl ? http(signerRpcUrl) : custom(connection.provider),
				publicClient,
			),
		});
		return {
			client: guardDispatch(
				signerTrackerBuilder.using(raw, publicClient),
				inFlight,
				{
					prompts: false,
				},
			),
			account,
		};
	});

	const accountExecutor = createExecutor({
		connection,
		walletClient,
		sendFrom: 'account',
		buildSignerClient,
	});

	const signerExecutor = createExecutor({
		connection,
		walletClient,
		sendFrom: 'signer',
		buildSignerClient,
	});

	const accountCannotSend = createAccountCannotSendStore();
	const errorDetails = createErrorDetailsStore();

	// The address each executor sends from, or undefined until it is ready. The
	// matching balance follows it, so a shown or gating balance always belongs to
	// the account that would actually pay.
	const addressOf = (executor: ExecutorStore) =>
		derived(executor, ($executor) =>
			$executor.status === 'ready' ? $executor.address : undefined,
		);

	// ----------------------------------------------------------------------------

	const txObserver = createTransactionObserver({
		finality,
		provider: connection.provider,
		// Injected wallets (e.g. MetaMask) can keep serving a stale pending view
		// from eth_getTransactionByHash (blockNumber null) for an already-mined
		// tx, while eth_getTransactionReceipt returns the real receipt. Fetch the
		// receipt directly in that case so inclusion is detected through the
		// user's own wallet-configured node (no dedicated/hardcoded RPC needed).
		alwaysFetchReceipt: true,
	});

	// NAMESPACED BY THE CHAIN, and with one world that changes nothing.
	//
	// The election decides which TAB polls for a transaction's receipt. With a
	// second context in the same tab - a second world, which is what
	// `establishConnection` exists for - an origin-wide election makes them
	// compete: one wins, and the loser's observer never runs at all, so its
	// transactions mine and stay "pending" forever with no error anywhere.
	// Measured on `with/embedded-chain`, 2026-09-19, and it took a chain dump
	// to see, because every other signal says the transaction succeeded.
	const tabLeader = createTabLeaderService({namespace: String(chain.id)});

	// EVERY CLIENT THAT SENDS FEEDS ACCOUNT DATA, so a transaction is recorded
	// whichever key signed it. Operations are keyed by the AUTHENTICATED account,
	// not by the sender, so the signer's moves, the account's transactions and
	// whatever a payer bought belong to the same player and land in one list. A
	// consumer that wants them apart filters on `from`, which is also what the
	// pending-operation UI already does when it decides whether the account that
	// sent something is one this app can replace it from.
	//
	// The rail is in `clients` rather than in `executors` because it is neither an
	// executor nor swappable: it is built once with the context and holds whatever
	// payer connects to it. Leaving it out was the whole of the bug this list
	// shape exists to make unrepeatable - see the connector's own header.
	const trackedWalletConnector = createTrackedWalletConnector({
		// The wallet client sends from the account it sends for, so its
		// broadcasts are filed into that account's data, connected or not. The
		// payment rail's sender is a payer: its broadcasts go to the connected
		// account's data.
		clients: [
			{client: walletClient, ownerOf: ownedBySender},
			payment.walletClient,
		],
		executors: [accountExecutor, signerExecutor],
		accountData,
		// A transaction that was broadcast but could not be filed as an operation
		// (the account went away between dispatch and answer) goes to the ledger,
		// which already holds a record for it and can now attach the hash. Without
		// this the app has a transaction on chain and no note of it anywhere, which
		// is the outcome the whole in-flight machinery exists to prevent.
		onUnrecordedBroadcast: ({from, nonce, hash}) =>
			inFlight.noteUnrecordedBroadcast({account: from, nonce, hash}),
		// A broadcast whose sender's data is not the one open now (the user
		// cancelled the connection while the wallet held it, or switched account)
		// is filed into that data, which takes a moment: the ledger holds the
		// record until it is on storage, and keeps the hash if it cannot be.
		onBroadcastBeingFiled: ({from, nonce, hash, filing}) =>
			inFlight.noteBroadcastBeingFiled({account: from, nonce, hash, filing}),
	});

	const txObserverConnector = createTransactionObserverConnector({
		accountData,
		txObserver,
	});

	// Whether this browser's signer may act for the account. Scoped to the
	// account AND its signer, so it resets when either changes, and gated the
	// same way the message poll is: with no app RPC there is nothing to read it
	// over until a wallet is connected.
	const signerAddress = derived(signer, ($signer) => $signer?.address);
	const delegation = createDelegationState({
		publicClient,
		// The one delegation fact this app owns: which of its contracts adopted
		// the library. The entry points come with the module.
		registry: delegationRegistryAddress(deployments.get()),
		// And the chain it is on, because a credential is bound to the PAIR: the
		// same address on another chain is another contract entirely. Same value
		// the connection declares its permission for, from the same place.
		chainId: deployments.get().chain.id,
		account,
		signer: signerAddress,
		fetchGate: chainFetchGate,
	});

	return {
		accountExecutor,
		signerExecutor,
		addressOf,
		signerAddress,
		delegation,
		accountCannotSend,
		errorDetails,
		txObserver,
		tabLeader,
		trackedWalletConnector,
		txObserverConnector,
	};
}

/** Navigation, the overlay registry that follows it, and the toast connector. */
function buildNavigation(params: {
	accountData: ReturnType<typeof buildChainConfig>['accountData'];
	chain: ReturnType<typeof buildChainConfig>['chain'];
	tab?: TabNavigation;
}) {
	const {accountData, chain, tab} = params;

	// ----------------------------------------------------------------------------
	// NAVIGATION AND OVERLAYS
	// ----------------------------------------------------------------------------

	// Inert until `#lib/kit` attaches a driver in the browser, so both are
	// constructible on the server (ADR-0002). The registry follows the service, so
	// closing view overlays on a route change is decided in one place rather than
	// by each feature. See ADR-0004 (`work` branch).
	//
	// A SECOND CONTEXT IN THE TAB (a world beside the app) does not build its
	// own: the tab has one history, and only the app's navigation ever gets a
	// driver. It takes the app's service and a SCOPE of the app's registry, so
	// its overlays push real entries, unwind in one stack with the app's, and
	// stay apart from the app's copies of the same overlay. See ./tab.ts.
	const navigation = tab?.navigation ?? createNavigationService();
	const overlays = tab
		? tab.overlays.scope(tab.scope)
		: createOverlayRegistry(navigation);

	const toastConnector = createToastConnector({
		accountData,
		overlays,
		notFoundYetMs: notFoundYetMs(chain),
		// what the app says, if it says anything: see ./toasts.ts
		operations: toasts().operations,
	});

	return {navigation, overlays, toastConnector};
}

/** What the paying account holds, what a call costs, and whether it can pay. */
function buildBalances(params: {
	publicClient: ReturnType<typeof buildConnection>['publicClient'];
	accountExecutor: ReturnType<typeof buildExecution>['accountExecutor'];
	signerExecutor: ReturnType<typeof buildExecution>['signerExecutor'];
	addressOf: ReturnType<typeof buildExecution>['addressOf'];
	chainFetchGate: ReturnType<typeof buildChainConfig>['chainFetchGate'];
	/** For an account that is short: see `createBalanceCheckStore`. */
	refill: AutoAccount['refill'] | undefined;
}) {
	const {
		publicClient,
		accountExecutor,
		signerExecutor,
		addressOf,
		chainFetchGate,
		refill,
	} = params;

	// ----------------------------------------------------------------------------
	// BALANCE AND COSTS
	// ----------------------------------------------------------------------------

	// Balance of the account that pays. One account sends everything here, so
	// there is one balance, and it is named for whose it is rather than for the
	// role it plays.
	// One balance per executor, named the same way. A call site that named the
	// executor it sends from names the matching balance, so the two can never
	// drift apart the way a single "the balance" did.
	//
	// Both are plain pollers over one address, and both are inert until something
	// subscribes: an app that never shows the signer's gas never fetches it, and
	// a deployment with no signer never has an address to fetch.
	const accountBalance = createBalanceStore({
		publicClient,
		account: addressOf(accountExecutor),
	});

	// The signer's gas. Not the same thing as "what the app spends": the signer
	// pays for what the app does on the user's behalf, and it starts empty, so
	// this is what the credits UI reads to tell the user they cannot move yet.
	const signerBalance = createBalanceStore({
		publicClient,
		account: addressOf(signerExecutor),
	});

	const gasFee = createGasFeeStore({
		publicClient: publicClient,
		fetchGate: chainFetchGate,
	});

	// No balance here: which account pays is now decided per call, not once at
	// construction. This app has exactly one payer, so every call site passes the
	// same pair, but passing it is what keeps the check and the sender from ever
	// disagreeing about whose funds were measured.
	const balanceCheck = createBalanceCheckStore({
		publicClient,
		gasFee,
		refill,
	});

	const offline = createOfflineStore();

	// Debug store for tx-observer processing stats
	const txObserverDebug = writable<TxObserverDebugState>({
		processCount: 0,
		lastProcessTime: null,
		isLeader: false,
	});

	return {
		accountBalance,
		signerBalance,
		gasFee,
		balanceCheck,
		offline,
		txObserverDebug,
	};
}

/**
 * Build the app context.
 *
 * Synchronous, and constructible off-browser: every service it composes idles
 * when browser APIs are absent, so this also runs during SSR and prerendering.
 * Nothing here starts IO; that belongs to `start()`, which the provider calls
 * from `onMount`. Readiness is expressed as store state, never as an
 * unresolved promise. See ADR-0002 (`work` branch).
 */
export function createCoreContext<App extends AppContext>(params: {
	createApp: AppFactory<App>;
	/**
	 * What this app's browser key is for, in this app's words.
	 *
	 * A PARAMETER rather than an import, for the same reason `createApp` is one:
	 * this file is the template's half and must not reach into the app's half.
	 * It arrives from `context/index.ts`, which is where the two are composed.
	 * See ui/delegation/grant for what happens when a shared component is left
	 * to guess this instead.
	 */
	signerGrant: SignerGrant;
	/**
	 * Which world this context describes. Defaults to the remote chain the app
	 * was built against, which is the only world most apps have.
	 */
	establishConnection?: ConnectionFactory;
	/**
	 * A service the account data syncs through across devices (`with/sync`
	 * hands waxdb). Omitted, the account data stays on this device. See
	 * account/sync.
	 */
	accountDataSync?: AccountDataSync;
	/**
	 * Whether this is the app's own world (`CoreContext.ownWorld`). Defaults to
	 * whether no `establishConnection` was given, which is right unless the app
	 * gives one for a place on its OWN chain (a game's table): such an app says
	 * true here.
	 */
	ownWorld?: boolean;
}): {
	context: CoreContext & Omit<App, 'start'>;
	start: () => () => void;
} {
	const {
		createApp,
		signerGrant,
		establishConnection = establishRemoteConnection,
	} = params;
	let cleanupBurnerWallet: (() => void) | undefined;
	/** Takes the player another tab has given this browser, if this one has none. */
	let adoptPlayer: (() => void) | undefined;
	let forgetPlayer: (() => void) | undefined;
	let burnerProvider:
		ReturnType<typeof initBurnerWallet>['provider'] | undefined;

	// Reasons the app cannot run. Collected rather than thrown: the context is
	// also constructed during SSR / prerender, where a throw would fail the build
	// instead of showing the user anything. See ADR-0002.
	const fatal = writable<string | undefined>(undefined);

	// SERVICE URLS ARE RESOLVED AGAINST THE PAGE, ONCE, HERE.
	//
	// A value like `//:8545` means "the host this page came from, port 8545",
	// which is what makes a dev stack reachable from a phone on the LAN: one
	// build cannot name a host that depends on who is asking. An ordinary URL
	// passes through untouched, so this is invisible to every configuration
	// that does not use the notation. See core/env/same-host.
	//
	// Resolved at the top rather than at each use, because the answer must be
	// the same for all of them: the app's RPC, the url handed to the wallet and
	// the burner's node are three consumers of one fact.
	const nodeURL = resolveURLForThisPage(PUBLIC_NODE_URL);
	const chainInfoNodeURL = resolveURLForThisPage(PUBLIC_CHAIN_INFO_NODE_URL);
	// The node url IS configured but cannot be resolved yet: the context is
	// being built on the server, and `//:8545` has no host to follow there.
	// The signer's RPC check must not call that missing, or the error screen is
	// prerendered into every page. See `resolveSignerRpc`'s `awaitingPage`.
	const nodeURLAwaitsPage =
		isSameHostURL(PUBLIC_NODE_URL) && !currentPageOrigin();

	// A context given a world of its own describes a world beside the app's
	// (see `CoreContext.ownWorld`), unless the app says otherwise.
	const ownWorld = params.ownWorld ?? params.establishConnection === undefined;

	// The players' account, for the app's own chain: a world beside it has its
	// own. `?burner=false` turns it off, as it does the wallet it is made with.
	//
	// Players who sign in themselves are given none, so nothing here is about the
	// burner for them: only their gas, and what the app needs, which no
	// `?burner=false` turns off.
	const autoAccountNamed = ownWorld ? PUBLIC_AUTO_ACCOUNT?.trim() : undefined;
	const {
		setup: setupPlayer,
		playersSignIn = false,
		guests: guestsDeclared = false,
		...autoAccountOptions
	} = autoAccountDeclaration();
	const wantsAutoAccount =
		!!autoAccountNamed && !playersSignIn && burnerOverride !== false;
	// A player who signs in may be a guest instead, with an account of this
	// browser's like the one above, and like it not with `?burner=false`.
	const mayHaveGuests = playersSignIn && !!guestsDeclared;
	const wantsGuests =
		!!autoAccountNamed && mayHaveGuests && burnerOverride !== false;
	const walletStorage = wantsGuests ? GUEST_STORAGE : BURNER_STORAGE;

	// A private link this page was opened with, taken in before the wallet is
	// made, which reads its key as it is.
	const deviceLinkDeclared =
		wantsAutoAccount || wantsGuests ? deviceLinkDeclaration() : undefined;
	const othersKey = deviceLinkDeclared?.storageKey ?? OTHER_PLAYERS;
	const arrived =
		deviceLinkDeclared && typeof window !== 'undefined'
			? takeArrival(window.localStorage, privateLinks, othersKey, walletStorage)
			: undefined;

	const burner = resolveBurnerWallet(
		burnerOverride,
		PUBLIC_USE_BURNER_WALLET || (wantsAutoAccount ? 'true' : ''),
		nodeURL,
	);
	// An explicit `?burner=true` that cannot be honoured is an error rather than
	// being silently ignored. It is raised in start() rather than here: it comes
	// from the URL, which is empty on the server, so setting it now would make
	// the browser's first render disagree with the prerendered HTML.
	const burnerFatal =
		burner.use === false && burner.error ? burner.error : undefined;
	// Browser-only: the burner announces itself over EIP-6963 on `window`. The
	// context is also constructed during SSR / prerender, where there is no
	// wallet to announce to. See ADR-0002.
	if (burner.use && typeof window !== 'undefined') {
		const impersonateAddresses = parseImpersonateAddresses(
			PUBLIC_IMPERSONATE_ADDRESSES,
			{
				onDropped: (entry) => {
					if (!import.meta.env.DEV) return;
					console.warn(
						`[burner] ignoring "${entry}" in PUBLIC_IMPERSONATE_ADDRESSES: ` +
							`it is not an address. The account picker will be one short.`,
					);
				},
			},
		);
		// An EMPTY list is a configuration, not a mistake: the e2e run pins it
		// empty (its suites send from the burner's own generated accounts), and a
		// node whose app signs in has nobody to impersonate, since an impersonated
		// address holds no key. So it is not warned about.
		const {cleanup, provider, walletManager} = initBurnerWallet({
			nodeURL: burner.nodeURL,
			// one account of its own for a player who is given one: an impersonated
			// address comes first, holds no key, and is the same in every browser
			impersonateAddresses: wantsAutoAccount ? [] : [...impersonateAddresses],
			name: BURNER_NAME,
			...(wantsAutoAccount ? {accountCount: 1} : {}),
		});
		cleanupBurnerWallet = cleanup;
		forgetPlayer = () => walletManager.clearAll();
		if (wantsAutoAccount)
			adoptPlayer = () =>
				adoptStoredPlayer(walletManager, currentPhrase(window.localStorage));
		burnerProvider = provider;
	}
	const guestNode = resolveBurnerWallet(
		burnerOverride,
		PUBLIC_USE_BURNER_WALLET || 'true',
		nodeURL,
	);
	const guestWallet =
		wantsGuests && guestNode.use && typeof window !== 'undefined'
			? createGuestWallet(guestNode.nodeURL)
			: undefined;
	if (guestWallet) {
		forgetPlayer = () => guestWallet.manager.clearAll();
		adoptPlayer = () =>
			adoptStoredPlayer(
				guestWallet.manager,
				currentPhrase(window.localStorage, GUEST_STORAGE),
			);
	}
	const guestOffer = () => {
		if (!guestWallet) return undefined;
		const offered =
			typeof guestsDeclared === 'function'
				? guestsDeclared(new URL(window.location.href))
				: guestsDeclared;
		return offered
			? {known: !!currentPhrase(window.localStorage, GUEST_STORAGE)}
			: undefined;
	};

	// How the app authenticates. `targetStep` is config (see core/connection/mode);
	// only the hosted-mechanism host comes from env. Total, so nothing here can
	// fail: there is no illegal combination left to reject.
	const {targetStep, walletHost, walletOnly} = resolveConnectionConfig(
		TARGET_STEP,
		PUBLIC_WALLET_HOST,
	);

	// ----------------------------------------------------------------------------
	// CONNECTION
	// ----------------------------------------------------------------------------

	// THE ORDER BELOW IS THE DEPENDENCY ORDER, and it is now checked rather than
	// described: each call takes what it needs from the ones above it, so moving
	// one is a type error here instead of an undefined capture at runtime.
	const {
		dataSecrets,
		connection: builtConnection,
		signInChoice,
		signer,
		chainInfo,
		rawPayment,
		hasLocalSigner,
		rawWalletClient,
		publicClient,
		account,
		deployments,
		walletPrompts,
		connectionNodeURL,
		forceRpcFailure,
	} = buildConnection({
		establishConnection,
		targetStep,
		walletHost,
		walletOnly,
		nodeURL,
		chainInfoNodeURL,
		ownWallet: guestWallet?.handle,
	});

	// AN ACCOUNT GIVEN TO THE PLAYER, or nothing at all when the setting is
	// empty. Decided from the variables as written rather than as resolved for
	// this page, so that the server and the browser refuse the same build, and
	// the reason is in the prerendered HTML too.
	const autoAccountSetting = resolveAutoAccount({
		setting: autoAccountNamed,
		chainId: deployments.get().chain.id,
		hasNode:
			(playersSignIn && !mayHaveGuests) ||
			!!PUBLIC_NODE_URL ||
			!!PUBLIC_USE_BURNER_WALLET?.startsWith('http'),
		hasFaucet: !!PUBLIC_FAUCET_API?.trim(),
	});
	if (!autoAccountSetting.use && autoAccountSetting.error)
		fatal.set(autoAccountSetting.error);
	const ownConnection = guestWallet
		? withGuestAskedFor(builtConnection, () => !!guestOffer())
		: builtConnection;
	// This browser's key goes with it: gas of its own, and the account's say-so.
	// `delegation` and the executors are built below, and exist by the time a
	// player acts.
	const playKey = createPlayKey({
		connection: builtConnection,
		publicClient,
		chain: deployments.get().chain,
		faucetApi: () => resolveURLForThisPage(PUBLIC_FAUCET_API),
		playersSignIn,
		isGuest: (state) => wantsGuests && isOnWallet(state, GUEST_WALLET),
		deps: () => ({delegation, accountExecutor, signerExecutor}),
	});
	const autoAccount =
		autoAccountSetting.use && (wantsAutoAccount || playersSignIn)
			? createAutoAccount({
					connection: keepingGivenAccount(ownConnection),
					publicClient,
					fund: playKey.fund,
					chainId: deployments.get().chain.id,
					faucetApi: () => resolveURLForThisPage(PUBLIC_FAUCET_API),
					playersSignIn,
					guests: wantsGuests ? {offer: guestOffer} : undefined,
					wallet: async () => {
						if (guestWallet) {
							// whoever is this browser's by now: another tab may have
							// switched, or set aside, the one this page has
							guestWallet.become(
								currentPhrase(window.localStorage, GUEST_STORAGE),
							);
							return {
								name: GUEST_WALLET,
								address: await guestWallet.address(),
							};
						}
						adoptPlayer?.();
						const accounts = (await burnerProvider?.request({
							method: 'eth_requestAccounts',
						})) as `0x${string}`[] | undefined;
						if (!accounts?.[0])
							throw new Error('the browser has no wallet of its own');
						return {name: BURNER_NAME, address: accounts[0]};
					},
					options: autoAccountOptions,
					// `services` is built below, and exists by the time a player acts
					// with the connection as it is: through the other, a transaction of the
					// setup's own would wait for the setup to end
					setup: async () => {
						await playKey.authorise();
						await setupPlayer?.({
							...services,
							connection: ownConnection,
							autoAccount: undefined,
						});
					},
				})
			: undefined;
	// Behind the connection itself, so that no call site has to know.
	const connection = autoAccount
		? withAutoAccount(ownConnection, autoAccount)
		: ownConnection;

	const {
		chain,
		appConfig,
		finality,
		txObserverProcessInterval,
		appRpcUrl,
		nonceNodes,
		hasAppRpc,
		canReadChain,
		chainFetchGate,
		clock,
		accountData,
		accountAwaitingSignIn,
		accountDataSyncControl,
		credits,
		signerRpcUrl,
	} = buildChainConfig({
		deployments,
		connection,
		account,
		targetStep,
		walletOnly,
		fatal,
		// THE CONNECTION'S, not the app's. See `EstablishedConnection.nodeURL`.
		//
		// ONE CASE IS LEFT OPEN RATHER THAN GUESSED AT: under HOSTED sign-in
		// (`walletOnly: false`) `resolveSignerRpc` treats a missing url as fatal,
		// because a hosted account may have no wallet to broadcast through, while
		// a world has no url and always has a wallet of its own, so the two rules
		// disagree. That combination exists on no branch here (this branch
		// has no wallet host, `with/hosted-account` has no embedded chain), so it
		// is named rather than solved blind.
		nodeURL: connectionNodeURL,
		// The APP's url, deliberately: it is the configured `PUBLIC_NODE_URL`
		// that cannot be resolved before there is a page. See
		// `resolveSignerRpc`'s `awaitingPage`.
		nodeURLAwaitsPage,
		accountDataSync: params.accountDataSync,
		dataSecrets,
		devNodeURL: resolveURLForThisPage(PUBLIC_DEV_NODE_URL),
	});

	const {inFlight} = buildInFlight({
		chain,
		clock,
		appRpcUrl,
		accountData,
		accountAwaitingSignIn,
		publicClient,
		account,
		deployments,
	});

	const deviceLink =
		autoAccount && deviceLinkDeclared
			? createDeviceLink({
					browser: typeof window === 'undefined' ? undefined : window,
					connection: builtConnection,
					// in an app whose players sign in, a link brings a guest
					autoAccount: {
						subscribe: autoAccount.subscribe,
						connect: autoAccount.guest?.play ?? autoAccount.connect,
					},
					walletName: wantsGuests ? GUEST_WALLET : BURNER_NAME,
					walletStorage,
					byRequest: wantsGuests,
					arrivals: privateLinks,
					arrived,
					othersKey,
					forget: () => forgetPlayer?.(),
					page: () => {
						const {href} = pageAddress(canonicalURL);
						return href === undefined ? undefined : new URL(href);
					},
					query: deviceLinkDeclared.query,
					acting: derived(
						[inFlight, deviceLinkDeclared.busy ?? readable(false)],
						([$inFlight, $busy]) => $inFlight.dispatching > 0 || $busy,
					),
					// the app's way, or what its data has yet to share, where it syncs
					beforeSwitch: async () =>
						deviceLinkDeclared.beforeSwitch
							? deviceLinkDeclared.beforeSwitch(services)
							: params.accountDataSync && accountData.get()?.syncNow(),
				})
			: undefined;

	const {walletClient, payment, signerTrackerBuilder} = buildWalletClient({
		clock,
		connection,
		walletPrompts,
		rawWalletClient,
		publicClient,
		inFlight,
		rawPayment,
		nonceNodeUrl: nonceNodes.sendUrl,
	});

	const {
		accountExecutor,
		accountCannotSend,
		errorDetails,
		signerExecutor,
		addressOf,
		signerAddress,
		delegation,
		txObserver,
		tabLeader,
		trackedWalletConnector,
		txObserverConnector,
	} = buildExecution({
		connection,
		walletClient,
		payment,
		accountData,
		signer,
		account,
		deployments,
		publicClient,
		signerRpcUrl,
		chainFetchGate,
		signerTrackerBuilder,
		chain,
		finality,
		inFlight,
	});

	// ONE NAVIGATION PER TAB. The app's own context (no `establishConnection`)
	// lends its navigation; a world beside it borrows it. See ./tab.ts.
	const tab = params.establishConnection ? borrowTabNavigation() : undefined;
	const {navigation, overlays, toastConnector} = buildNavigation({
		accountData,
		chain,
		tab,
	});
	// Lent at construction, because a world can be built before this context's
	// start() runs (a child page mounts before the layout's Context does), and
	// lent again on every start(), because teardown revokes it.
	const lend = () =>
		params.establishConnection
			? undefined
			: lendTabNavigation({navigation, overlays});
	let revokeLend = lend();

	const {
		accountBalance,
		signerBalance,
		gasFee,
		balanceCheck,
		offline,
		txObserverDebug,
	} = buildBalances({
		publicClient,
		accountExecutor,
		signerExecutor,
		addressOf,
		chainFetchGate,
		refill: autoAccount && playKey.refill,
	});

	// WHAT THE PAYER HOLDS, on the payer's own node.
	//
	// Only ever read when a rail payment is being REPLACED, to price the
	// replacement against the account that will actually pay it. It has to be the
	// rail's public client for the same reason the rail's tracked client is: the
	// payer connects their own wallet, wherever it happens to be pointed, and the
	// app's node has no standing to answer for it.
	//
	// Idle while the rail is dormant, which is its normal state: `payerAddressOf`
	// is undefined with nobody connected, and a polling store with a falsy source
	// fetches nothing. So this costs nothing until the user is actually paying.
	const payerBalance = createBalanceStore({
		publicClient: payment.publicClient,
		account: derived(payment.connection, ($payment) =>
			payerAddressOf($payment),
		),
	});

	// EVERY ROUTE THIS APP CAN SEND FROM. Three of them: the authenticated
	// account, the local signer, and whichever wallet paid on the rail. A route
	// that can send but is not registered can never replace its own stuck
	// transactions, and that is not hypothetical, it is the bug this whole
	// mechanism exists for. Composed in ./sender-registry, which is a file of its
	// own so the composition can be tested without building a chain.
	const senders: SenderRegistry = createSenderRegistry({
		connection,
		payment,
		accountExecutor,
		signerExecutor,
		accountBalance,
		signerBalance,
		payerBalance,
	});

	// ----------------------------------------------------------------------------
	// THE APP'S OWN HALF
	// ----------------------------------------------------------------------------

	// BUILT HERE, PARTWAY THROUGH, and the position is the whole design.
	//
	// Everything above is true of any app built on this template, and everything
	// the app itself composes (its chain reads, its view model) lives in `./app.ts`
	// and is replaced by a fork. Core builds it rather than the reverse because the
	// dependencies run BOTH ways and only this order resolves them: the app needs
	// the connection, the executor, the balances and the safety checks, which all
	// exist by now, and core's refresh connector, RPC-health inputs and
	// `refreshChainData` below all need the app's `onchainState`.
	//
	// THE LINE IS DRAWN AT `onchainState`, deliberately, and that is the ONLY
	// reason anything is left below. Everything that does not need the app's chain
	// reads was moved above this point, so `CoreServices` can offer it: an app that
	// needs a balance or a balance check at CONSTRUCTION (a purchase flow, a game
	// crediting a signer) would otherwise have to reorder this file, which two
	// descendants independently did before this moved.
	//
	// Injected as a factory rather than imported, so this file names no app
	// module and a descendant swaps its half by passing a different one.
	const services: CoreServices = {
		connection,
		publicClient,
		deployments,
		account,
		accountData,
		accountExecutor,
		walletClient,
		accountBalance,
		balanceCheck,
		autoAccount,
		errorDetails,
		txObserver,
		clock,
		chainFetchGate,
		canReadChain,
		hasAppRpc,
		ownWorld,
		appConfig,
	};
	const app = createApp(services);
	// `start` is lifecycle rather than context, so it is held back from the
	// spread below; everything else, `onchainState` included, goes into the
	// context without this file needing to know what it is. Core reads
	// `onchainState` by name too, for exactly what `AppContext` says.
	//
	// The app's members are spread WHOLE rather than with `onchainState` taken
	// out and put back: TypeScript cannot see `Omit<App, 'onchainState' |
	// 'start'>` plus `onchainState` as `Omit<App, 'start'>` for a generic `App`,
	// and the runtime object is the same either way.
	const {start: startApp, ...appContext} = app;
	const {onchainState} = app;

	// Both chain reads that a transaction of ours can invalidate: the messages,
	// and whether the signer is still a delegate. The registration lands in a
	// transaction the app itself sent, so without the second one the UI would go
	// on refusing to send until the next slow poll.
	const onchainStateRefreshConnector = createOnchainStateRefreshConnector({
		txObserver,
		stores: [onchainState, delegation],
	});

	// Health reflects whether we can read the chain right now. All inputs share
	// one transport, so any recent success (e.g. the 5s onchain-state poll, or a
	// user Retry) means the RPC is up and clears the banner, without waiting for
	// the slow gas poller to retry.
	const rpcHealth = createRpcHealthStore({
		inputs: [accountBalance, gasFee, onchainState],
	});

	// Wallet nonce-cache detection. Only meaningful with a trusted node to compare
	// the wallet against, and only on a local dev chain id (where restarting the
	// node desyncs the wallet's cached nonce and silently strands transactions),
	// whatever the build: see `resolveNonceNodes`. Otherwise the no-op store, so
	// nothing runs.
	const nonceCache = nonceNodes.checkUrl
		? createNonceCacheStore({
				connection,
				account,
				txObserver,
				nodeRpcUrl: nonceNodes.checkUrl,
				sendsUseNodeNonce: nonceNodes.sendUrl !== undefined,
			})
		: inactiveNonceCacheStore;

	// A local dev chain reset under the same id (its genesis changed since the
	// last visit), said BEFORE a browser wallet signs with its stale cached
	// nonce. Not gated on a dev build: a production build pointed at a local
	// chain (the e2e's, a LAN box's) meets resets too, and the store itself only
	// speaks on a local dev chain id and to a wallet that prompts. See
	// core/connection/chain-reset.
	const chainReset =
		typeof localStorage !== 'undefined'
			? createChainResetStore({
					storage: localStorage,
					chain,
					connection,
				})
			: inactiveChainResetStore;

	// Refresh every chain read at once. Used by Retry actions and the health
	// banner so a single click heals the whole health picture, not just one store.
	const refreshChainData = () => {
		void onchainState.update();
		void gasFee.update();
		void accountBalance.update();
		// No-op when there is no signer (the poller's gate refuses the fetch), so
		// this stays safe in an app that does not sign in.
		void signerBalance.update();
	};

	// The yes/no questions the app has to ask before going on: "carry on with
	// what you were doing?", "really give up on a run the wallet may still act
	// on?". One mechanism, one modal, and the words come from whoever asks.
	//
	// Built on the overlay registry (it is a prompt overlay), which is why it is
	// created after it and handed it here rather than reaching for a global. See
	// core/ui/confirm and ADR-0004 (`work` branch).
	const confirmation = createConfirmation(overlays);

	// Built here rather than in the component that shows it, because the account
	// panel and the insufficient-funds modal must drive the SAME flow: the modal
	// opens it for a transaction that is already blocked, and the panel opens it
	// on its own, and a second instance would let both run at once.
	const topUp = createTopUpFlow(
		{
			// as it is: "Sign in again" is for the player's own account, and must not
			// come back as the one the browser gives (`autoAccount`)
			connection: ownConnection,
			payment,
			signerBalance,
			credits,
			signerGrant,
			deployments,
			accountExecutor,
			signerExecutor,
			accountBalance,
			publicClient,
			balanceCheck,
			delegation,
			confirmation,
		},
		{
			// The app's faucet, as `#lib/index.js` composes it (and the layout
			// provides it to the faucet's components).
			faucetApi: faucet.api(),
			faucetLink: faucet.link() ?? '',
			hasFaucet: faucetConfigured(faucet),
		},
	);

	// Getting past "this browser may not act for you yet" WITHOUT losing what the
	// user was doing. Built here for the same reason the top-up flow is: the send
	// that was interrupted waits on it, and the modal that resumes it has to be
	// driven by the same instance. See ui/delegation/delegation-check.
	const delegationCheck = createDelegationCheckStore({
		delegation,
		topUp,
		confirmation,
	});

	const context: CoreContext & Omit<App, 'start'> = {
		fatal: {subscribe: fatal.subscribe},
		ownWorld,
		gasFee,
		accountBalance,
		rpcHealth,
		nonceCache,
		chainReset,
		refreshChainData,
		hasAppRpc,
		canReadChain,
		forceRpcFailure,
		offline,
		connection,
		signInChoice,
		walletClient,
		accountExecutor,
		senders,
		accountCannotSend,
		errorDetails,
		publicClient,
		account,
		deployments,
		accountData,
		accountDataSync: accountDataSyncControl,
		clock,
		txObserver,
		txObserverDebug: {subscribe: txObserverDebug.subscribe},
		balanceCheck,
		autoAccount,
		deviceLink,
		inFlight,
		navigation,
		overlays,
		signerBalance,
		credits,
		signerGrant,
		payment,
		signerExecutor,
		hasLocalSigner,
		topUp,
		delegationCheck,
		confirmation,
		// This branch's own: whether the signer may act for the account. Core, not
		// app: the delegation is a property of how this variant authenticates, and
		// the greeting demo merely reads it.
		delegation,
		// The app's half, spread so a descendant adding members never edits this
		// literal. See AppContext.
		...appContext,
	};

	// Dev/debug: expose the whole context on globalThis for console access
	// (e.g. `context.balance`). Self-maintaining: new context members appear
	// automatically. Delete this line if you don't want it.
	if (typeof window !== 'undefined') {
		// Guarded: this runs during context construction, so a global that refuses
		// assignment (an accessor with no setter, which is how two wallet
		// extensions fail over `window.ethereum`) would throw here and take the
		// whole app down for the sake of a console convenience.
		try {
			(globalThis as any).context = context;
		} catch {
			// Nothing to do: the app runs fine without the console handle.
		}
	}

	return {
		context,
		start: () => {
			// Raised here, not at construction: it is derived from the URL, which
			// only exists in the browser. Doing it on mount keeps the first client
			// render identical to the prerendered HTML.
			if (burnerFatal) fatal.set(burnerFatal);

			// we trigger it so it is always availabe
			const unsubscribeFromBalance = accountBalance.subscribe(() => {});
			// we trigger it so it is always availabe
			const unsubscribeFromGasFee = gasFee.subscribe(() => {});

			// What a credit is worth, and what a new player's key is given, depend
			// on the chain's gas prices, which its blocks are asked about.
			const stopFollowingGasRules = gasRulesOf(chain).follow(publicClient);

			tabLeader.start();
			const stopDeviceLink = deviceLink?.start();
			const onStorage = () => adoptPlayer?.();
			window.addEventListener('storage', onStorage);

			const stopTxObserverLoop = startTxObserverLoop({
				tabLeader,
				txObserver,
				intervalMs: txObserverProcessInterval,
				// App concern: record debug stats. The core loop stays free of any
				// app-specific state shape.
				onProcess: () =>
					txObserverDebug.update((state) => ({
						...state,
						processCount: state.processCount + 1,
						lastProcessTime: Date.now(),
					})),
				onLeadershipChange: (isLeader) =>
					txObserverDebug.update((state) => ({...state, isLeader})),
			});

			trackedWalletConnector.connect();
			txObserverConnector.connect();
			toastConnector.connect();
			onchainStateRefreshConnector.connect();

			// Records, reconciliation, the watcher and the unload guard, started as
			// one thing. See startInFlightTracking for why those four belong
			// together and why the guard is registered from domain state.
			const stopInFlightTracking = startInFlightTracking({
				ledger: inFlight,
				// The account whose DATA is ready, not merely connected: where the app
				// signs in, its data (encrypted) is read only after the sign-in, and a
				// pass before it leaves its records waiting (`'locked'`), so the pass
				// that answers them is this one.
				account: derived(accountData.lifecycle$, ($lifecycle) =>
					$lifecycle.status === 'ready' ? $lifecycle.account : undefined,
				),
				navigation,
			});

			// SAY SO IF NOBODY EVER ATTACHED A DRIVER.
			//
			// The navigation service is inert without one and every call is a no-op,
			// which is right on the server and a silent catastrophe in a browser: no
			// URL updates, no history entries, no back-closes-the-overlay, no unload
			// guard. Nothing looks broken, because prompt overlays keep working. This
			// warning is checked from the SERVICE rather than the adapter component,
			// so it also covers the case where that component never mounted at all,
			// which is the one its own fallback cannot catch.
			const attachCheck =
				import.meta.env.DEV && typeof window !== 'undefined'
					? setTimeout(() => {
							if (navigation.current()) return;
							console.warn(
								'[navigation] no driver is attached, so the app does not know ' +
									'where it is: overlay URLs, the back gesture and the unload ' +
									'guard are all inert. Is <KitNavigation /> mounted? See ' +
									'src/lib/kit/README.md, and appNavigation.attached() in the ' +
									'console.',
							);
						}, 5_000)
					: undefined;

			// Last, so the app can rely on everything core started above, and torn
			// down first below for the same reason.
			revokeLend = lend();
			const stopApp = startApp?.();

			return () => {
				stopApp?.();
				stopDeviceLink?.();
				window.removeEventListener('storage', onStorage);
				cleanupBurnerWallet?.();
				guestWallet?.cleanup();
				trackedWalletConnector.disconnect();
				txObserverConnector.disconnect();
				toastConnector.disconnect();
				onchainStateRefreshConnector.disconnect();
				stopTxObserverLoop();
				stopInFlightTracking();
				if (attachCheck !== undefined) clearTimeout(attachCheck);
				// A scope stops only its own overlays; the app's navigation is the
				// app's to stop, not a second context's.
				overlays.stop();
				if (!tab) navigation.stop();
				revokeLend?.();
				tabLeader.stop();
				unsubscribeFromBalance();
				unsubscribeFromGasFee();
				stopFollowingGasRules();
			};
		},
	};
}
