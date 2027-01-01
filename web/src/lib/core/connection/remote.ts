import {deployments} from '#lib/deployments-store.js';
import {
	createConnection,
	type ConnectionStore,
	type PermissionDeclaration,
	type UnderlyingEthereumProvider,
	type WalletHandle,
} from '@etherplay/connect';
import {EthereumWalletConnector} from '@etherplay/wallet-connector-ethereum';
import {derived} from 'svelte/store';
import {createPublicClient, createWalletClient, custom} from 'viem';
import {pollingIntervalOf} from './block-time';
import {createRpcFaultFlag, wrapProviderWithFault} from './rpc-fault';
import {chainRpcUrlForWallet} from './chain-rpc-url';
import {createChainClock, keepChainClock} from './chain-clock';
import {readNodeTime} from './node-time';
import {atPresentTime} from './present-time';
import {packagedSignIn} from './packaged-app';
import type {TargetStep} from './mode';
import type {
	Account,
	ChainInfo,
	DeploymentsStore,
	EstablishedConnection,
	OptionalSigner,
	TypedPublicClient,
	TypedWalletClient,
} from './types';

/**
 * Options controlling how the connection authenticates.
 *
 * `targetStep` is the app's own configuration (see ./mode), NOT derived from
 * `walletHost`. `walletHost` only adds the hosted mechanisms (email, social);
 * without one the connection still signs in, using a built-in wallet.
 */
export type ChainConnectionOptions = {
	nodeURL?: string;
	targetStep: TargetStep;
	walletHost?: string;
	walletOnly: boolean;
	/**
	 * What the app asks the HOST for at connect time, and gets an answer to for
	 * every entry.
	 *
	 * Passed through rather than assembled here: WHICH contract on WHICH chain
	 * an app wants to act at is the app's own fact (see context/config), while
	 * this module only knows how a connection is made.
	 *
	 * Hosted configurations only, and the library's types now enforce that: it
	 * is refused on `walletOnly: true` and on `targetStep: 'WalletConnected'`,
	 * because neither has a host that could mint anything. Those owners sign at
	 * the moment of use instead, through `connection.getDelegation`, which is
	 * the better moment anyway: consent at the point of use rather than at the
	 * door, and nothing minted for a contract the app never touches.
	 */
	permissions?: PermissionDeclaration[];
	/**
	 * THE WALLETS THIS CONNECTION MAY USE, when they are not the page's.
	 *
	 * Omit it and the connection discovers wallets over EIP-6963, which is what
	 * an app wants: the player's wallets are the player's. A WORLD that brings
	 * its own passes it here, and the consequence is the point - with one
	 * wallet holding one account there is nothing to pick, so the player is
	 * never asked to choose between a wallet they were given and one that
	 * cannot reach the chain in question.
	 *
	 * A supplied wallet is also the only kind that can declare `autoApproves`,
	 * since an EIP-6963 announcement has no field for it. That declaration is
	 * what keeps "confirm this in your wallet" off the screen for a wallet that
	 * asks nobody anything.
	 */
	wallets?: WalletHandle<UnderlyingEthereumProvider>[];
	/**
	 * Whether to adopt the wallet's current account instead of asking.
	 *
	 * Deliberately NOT set by this app (see the note in createChainConnection):
	 * a wallet holding several accounts must let the user choose. A world whose
	 * wallet holds exactly one has no choice to offer.
	 */
	useCurrentAccount?: 'always' | 'whenSingle' | false;
	/**
	 * Namespace for this connection's persisted state.
	 *
	 * REQUIRED whenever an app builds a SECOND connection, for the reason
	 * `createPaymentConnection` gives at length: every connection persists "the
	 * wallet I last used", and two that share a slot auto-reconnect as each
	 * other. The app's own connection deliberately has none, so it keeps the
	 * unprefixed keys it has always used.
	 *
	 * A WORLD needs one for a sharper version of the same reason: the wallet a
	 * player used on a chain in the tab is not the wallet they use on the remote
	 * chain, and it cannot be - the two chains do not have the same accounts.
	 */
	storagePrefix?: string;
	/**
	 * The site's canonical URL. Read only in a packaged app, whose hosted
	 * accounts are the website's: see ./packaged-app.
	 */
	website?: string;
	/**
	 * A wallet of the app's own, beside those the page announces and known to this
	 * connection alone. `createGuestWallet` in core/auto-account makes one.
	 */
	ownWallet?: WalletHandle<UnderlyingEthereumProvider>;
};

/**
 * The page's wallets, and one the app brings.
 *
 * NOT ANNOUNCED OVER EIP-6963, which is page-wide: every other connection would
 * have it, a payment's too, and the connector takes any announcement as a reason
 * to leave out a `window.ethereum` that makes none (a wallet app's browser).
 */
class ConnectorWithOwnWallet extends EthereumWalletConnector {
	constructor(private own: WalletHandle<UnderlyingEthereumProvider>) {
		super();
	}
	override fetchWallets(
		announced: (wallet: WalletHandle<UnderlyingEthereumProvider>) => void,
	) {
		announced(this.own);
		super.fetchWallets(announced);
	}
}

/**
 * The connection store: a discriminated union of the configurations this app
 * can create (discriminants: `targetStep` / `walletOnly`).
 *
 * - `'SignedIn'`: the user signs once and the app gains a local signer. With a
 *   `walletHost` that also enables email/social; without one it is wallet-only
 *   sign-in, which needs no backend at all (the signer is derived locally from
 *   the signature).
 * - `'WalletConnected'`: stop at a connected wallet. No signature, no signer.
 *
 * All variants share the same store VALUE type (`Connection`), so `$connection`
 * reads are uniform; only methods like `ensureConnected`/`isTargetStepReached`
 * differ in how far they promise to take the user. Code needing the SignedIn
 * surface narrows first, e.g. `connection.targetStep === 'SignedIn'`.
 */
export type ChainConnection =
	| ConnectionStore<UnderlyingEthereumProvider, 'SignedIn', false>
	| ConnectionStore<UnderlyingEthereumProvider, 'SignedIn', true>
	| ConnectionStore<UnderlyingEthereumProvider, 'WalletConnected', true>;

/** How to ask the time of the chain's node, over its URL: a wallet does not say it. */
function askTimeOf(
	chain: {rpcUrls?: {default: {http: readonly string[]}}},
	nodeURL?: string,
) {
	const url = nodeURL || chain.rpcUrls?.default.http[0];
	return url ? () => readNodeTime(url) : undefined;
}

/**
 * Create the PAYMENT connection: a second, independent connection used only to
 * pay.
 *
 * Separate from the app connection because the payer is not necessarily the
 * player. Credits are bought for a signer, and the wallet that funds them may
 * be a different account, a different device's wallet, or eventually a card
 * processor acting on the user's behalf. Sharing one connection would force the
 * player to disconnect and reconnect as the payer to buy anything, and would
 * overwrite the session they are playing in.
 *
 * Differences from the app connection, all deliberate:
 * - `targetStep: 'WalletConnected'`: paying needs a wallet that can sign a
 *   transaction, not an identity. There is nothing to sign in to.
 * - `autoConnect: false`: this must stay dormant until the user asks to pay.
 *   Auto-connecting would pop a wallet prompt on page load for a purchase
 *   nobody has started.
 * - `useCurrentAccount` is OMITTED, for the same reason the app connection omits
 *   it: setting it makes the connection auto-pick an account and skip
 *   `ChooseWalletAccount`, so a wallet holding several accounts never lets the
 *   user choose. It was briefly set here on the theory that a payment is a
 *   one-shot act that should just use whatever the wallet has selected. That is
 *   backwards. WHICH account pays is the one decision a payment actually has,
 *   and the account a wallet happens to have selected is rarely the one holding
 *   the money the user means to spend. The symptom was a top-up naming a payer
 *   the user had never picked, and a different one each time.
 * - `storagePrefix`: REQUIRED for correctness, not tidiness. Both connections
 *   persist "the wallet I last used", and without a prefix they share one slot:
 *   paying with a different wallet than the player signed in with would leave
 *   the app auto-reconnecting the player as the payer on the next page load.
 *   Prefixing gives each connection its own slot. The top-up flow additionally
 *   clears it before every payment (see ui/credits/top-up-flow), so the payer is
 *   chosen afresh each time rather than inherited from the last purchase.
 */
export function createPaymentConnection(
	chainInfo: ChainInfo,
	options?: {nodeURL?: string},
) {
	return createConnection({
		targetStep: 'WalletConnected',
		nodeURL: options?.nodeURL,
		chainInfo,
		storagePrefix: PAYMENT_STORAGE_PREFIX,
		prioritizeWalletProvider: true,
		autoConnect: false,
	});
}

/**
 * The chain a connection is made TO, which is either an endpoint or a provider.
 *
 * `ChainInfo` is this app's own exported chain (see deployments-store), whose
 * `rpcUrls` is how a remote chain is reached. A chain that runs IN THE TAB has
 * no URL: it is an object with a `request` method, and @etherplay/connect takes
 * one (`ChainInfo<P>` is `{rpcUrls}` OR `{provider}`, and it reads the provider
 * lazily, per request). This alias is what lets the same connection-building
 * code serve both, so that WHERE the chain runs is not a second way to
 * authenticate - see `ConnectionFactory` in context/core.
 */
export type ConnectableChainInfo =
	| ChainInfo
	| (Omit<ChainInfo, 'rpcUrls'> & {
			rpcUrls?: ChainInfo['rpcUrls'];
			provider: UnderlyingEthereumProvider;
	  });

/**
 * Create the app's connection store.
 *
 * This is the single place the connection is configured. Its return type is
 * re-exported as `ChainConnection` (see ./types): the union of the possible
 * configurations, so changing `TARGET_STEP` or adding a `walletHost` never
 * requires touching type definitions elsewhere.
 */
export function createChainConnection(
	chainInfo: ConnectableChainInfo,
	options: ChainConnectionOptions,
): ChainConnection {
	const {
		nodeURL,
		targetStep,
		walletHost,
		walletOnly,
		permissions,
		website,
		storagePrefix,
		wallets,
		useCurrentAccount,
	} = options;

	// SUPPLIED AS ONE OBJECT, which 0.14.0 made safe. `walletConnector` used to
	// be the DISCRIMINANT between two overloads of `createConnection`, so a
	// spread that may or may not carry a key matched neither and an explicit
	// `undefined` selected the wrong one - this branch was written out by hand
	// twice because of it. Every overload now accepts these as optional, so
	// there is one shape again.
	const supplied = {
		...(storagePrefix ? {storagePrefix} : {}),
		...(wallets ? {wallets} : {}),
		...(useCurrentAccount ? {useCurrentAccount} : {}),
	};
	const walletConnector =
		options.ownWallet && new ConnectorWithOwnWallet(options.ownWallet);

	// Note: `useCurrentAccount` is intentionally omitted. Setting it would make
	// the connection auto-pick an account and skip `ChooseWalletAccount`, so a
	// wallet exposing several accounts would never let the user choose. Omitting
	// it routes multi-account wallets to the account picker; single-account
	// wallets still go straight to `WalletConnected` (the confirm step).
	if (targetStep === 'SignedIn') {
		// Sign-in derives the local signer. Two flavours, chosen by whether a
		// hosted service is configured, and the store type covers both:
		//
		// - with a host: every mechanism, including email and social, which are
		//   popup flows served by that host.
		// - without one (`walletOnly`): built-in wallets only. Still a full
		//   sign-in, because the signer comes from a signature over an
		//   origin-scoped message that the wallet produces locally. No backend is
		//   involved, so this is a complete configuration rather than a degraded
		//   one.
		//
		// Branching on `walletHost` rather than on `walletOnly`, though they are
		// the same condition (see resolveConnectionConfig): the hosted overload
		// requires a `string`, and only testing the host itself narrows away the
		// `undefined`. This is also the one place where the host legitimately
		// decides something, since it decides which MECHANISMS exist, never the
		// target step.
		if (walletOnly || !walletHost) {
			// NO `permissions` here, and the overload refuses them: this
			// configuration has no host, so there is nobody to ask and nothing to
			// pre-generate. The owner is a live wallet, so the credential is asked
			// for when it is wanted. Nothing is missing as a result.
			return createConnection<UnderlyingEthereumProvider>({
				targetStep: 'SignedIn',
				walletOnly: true,
				nodeURL,
				chainInfo,
				prioritizeWalletProvider: true,
				autoConnect: true,
				walletConnector,
				rememberSignedInAccounts: true,
				...supplied,
			});
		}
		return createConnection<UnderlyingEthereumProvider>({
			targetStep: 'SignedIn',
			walletHost,
			nodeURL,
			chainInfo,
			permissions,
			...packagedSignIn(website),
			prioritizeWalletProvider: true,
			autoConnect: true,
			walletConnector,
			// An account signed in earlier in this tab comes back without a
			// signature or a confirm step, after a Cancel or when the wallet
			// switches back to it (connect keeps it in memory only, and forgets it
			// on disconnect).
			rememberSignedInAccounts: true,
			...supplied,
		});
	}

	// No signer wanted: stop at a connected wallet, so the user is never asked
	// to sign anything they did not initiate.
	return createConnection<UnderlyingEthereumProvider>({
		targetStep: 'WalletConnected',
		nodeURL,
		chainInfo,
		prioritizeWalletProvider: true,
		autoConnect: true,
		walletConnector,
		...supplied,
	});
}

/**
 * Namespace for the payment connection's persisted state. The app connection
 * deliberately has none, so it keeps the unprefixed keys it has always used and
 * existing sessions survive.
 */
export const PAYMENT_STORAGE_PREFIX = 'payment:';

/**
 * The payment connection plus the clients bound to it.
 */
export type PaymentRail = {
	connection: ReturnType<typeof createPaymentConnection>;
	walletClient: TypedWalletClient;
	publicClient: TypedPublicClient;
};

/**
 * WHICH ACCOUNT the payment connection is currently holding, if any.
 *
 * One line, and it is here rather than inline at each caller because "who is the
 * payer right now" is asked from more than one place and answered wrongly in
 * more than one way. A payment flow asks it to size an offer; the
 * insufficient-funds modal asks it to work out whether the account that is short
 * is the wallet the user chose to pay with, which decides both what it calls
 * that account and which remedy it offers.
 *
 * `undefined` while the rail is dormant, which is its normal state: it is built
 * with `autoConnect: false` and holds nobody until the user asks to pay. That is
 * a real answer and callers must treat it as one - an unconnected rail is not a
 * match for anything, and guessing otherwise names a wallet the user never
 * picked.
 *
 * NOT the account a WALLET has switched to behind the connection's back. On an
 * account change @etherplay/connect deliberately leaves `account` alone and
 * records the new address separately, because adopting it silently would change
 * who is paying without asking. This reports what the connection holds.
 */
export function payerAddressOf($payment: unknown): `0x${string}` | undefined {
	return ($payment as {account?: {address?: `0x${string}`}} | undefined)
		?.account?.address;
}

/**
 * The payment rail, built up front BY THE APP THAT WANTS ONE.
 *
 * Deliberately not built by `establishRemoteConnection`, and this is the one
 * place the connection layer is composed rather than configured. Selling credits
 * is not a setting on how far the connection authenticates: it is a second thing
 * an app may or may not do, and an app that does not do it must not pay for a
 * second connection it never uses. There is no `targetStep` that implies this,
 * so there is no flag for it - an app that takes payments calls this, and an app
 * that does not never names it and never constructs it.
 *
 * Hand it the same `chainInfo` the app connection was built from (returned by
 * `establishRemoteConnection`), so the payer's wallet is told about the chain
 * the same way the player's was. Its clients deliberately do NOT go through the
 * app's fault-injection wrapper: forcing an RPC outage is a debug tool for the
 * app's own reads, not a way to break payments.
 *
 * Built up front rather than on first use. It was briefly deferred, to avoid a
 * second connection during startup: before @etherplay/connect 0.2.0 that
 * corrupted the first connection's wallet list (both dispatched the page-wide
 * `eip6963` request and announcements were appended without deduplication).
 * 0.2.0 deduplicates, so that reason is gone, and deferring cost something worse
 * than it saved: the flow UI is bound to a connection, and a connection that
 * does not exist yet cannot have one. Paying then hung with no dialog and no
 * explanation whenever the payment connection needed the user to choose between
 * two installed wallets.
 *
 * Still dormant: `autoConnect: false` means constructing it talks to nobody and
 * raises no wallet prompt. It only acts when something calls `ensureConnected`.
 */
export function createPaymentRail(
	chainInfo: ChainInfo,
	options?: {nodeURL?: string},
): PaymentRail {
	const connection = createPaymentConnection(chainInfo, options);
	const provider = atPresentTime(
		connection.provider,
		createChainClock(chainInfo),
		askTimeOf(chainInfo, options?.nodeURL),
	);
	return {
		connection,
		walletClient: createWalletClient({
			chain: chainInfo,
			transport: custom(provider),
		}),
		publicClient: createPublicClient({
			chain: chainInfo,
			transport: custom(provider),
			pollingInterval: pollingIntervalOf(chainInfo),
		}) as TypedPublicClient,
	};
}

/**
 * Build the connection and the clients that hang off it.
 *
 * Synchronous on purpose: `createConnection` returns immediately in an
 * `{step: 'Idle', loading: true}` state and resolves into itself in the
 * background, so there is nothing to await here. Connecting is user-interactive
 * and can fail, which makes it precisely the wrong thing to block construction
 * on. Readiness is read from the store instead. See ADR-0002 (`work` branch).
 */
export function establishRemoteConnection(options: {
	nodeURL?: string;
	chainInfoNodeURL?: string;
	targetStep: TargetStep;
	walletHost?: string;
	walletOnly: boolean;
	permissions?: PermissionDeclaration[];
	/**
	 * The records this connection describes, when they are not the build's:
	 * the same chain with the game at another address (a table for a fixed
	 * set of players, `#lib/game/lobby/table`). Defaults to the build's.
	 */
	deployments?: DeploymentsStore;
	website?: string;
	/** See `ChainConnectionOptions.ownWallet`. */
	ownWallet?: WalletHandle<UnderlyingEthereumProvider>;
}): EstablishedConnection {
	const records = options.deployments ?? deployments;
	// Use .get() for synchronous access
	const currentDeployments = records.get();

	// Cast to ChainInfo to preserve the literal type even when modifying rpcUrls.
	// The structure is the same, just the RPC URL may change. An empty
	// `rpcUrls.default.http` is a valid, supported state: when no RPC is baked in
	// (and no PUBLIC_NODE_URL is set) the connection falls back to the user's
	// wallet provider (prioritizeWalletProvider), so this is never an error.
	//
	// The override gets the export's per-id rule back (`?chainId=<id>` for a
	// fresh dev chain id, see ./chain-rpc-url): replacing the URL would drop it,
	// and a wallet refuses a second network on a URL another one uses.
	const chainInfoNodeURL = chainRpcUrlForWallet(
		options.chainInfoNodeURL,
		currentDeployments.chain.id,
	);
	const chainInfo: ChainInfo = chainInfoNodeURL
		? ({
				...currentDeployments.chain,
				rpcUrls: {
					...currentDeployments.chain.rpcUrls,
					default: {
						...currentDeployments.chain.rpcUrls.default,
						http: [chainInfoNodeURL],
					},
				},
			} as ChainInfo)
		: currentDeployments.chain;

	return establishConnectionOn({
		chainInfo,
		deployments: records, // the imported HMR-aware store, unless told otherwise
		nodeURL: options.nodeURL,
		targetStep: options.targetStep,
		walletHost: options.walletHost,
		walletOnly: options.walletOnly,
		permissions: options.permissions,
		website: options.website,
		ownWallet: options.ownWallet,
	});
}

/**
 * EVERYTHING THAT HANGS OFF A CONNECTION, given a chain and its records.
 *
 * This is `establishRemoteConnection` with the two world-shaped facts taken
 * out: WHICH chain, and WHICH deployment records. It was extracted for the
 * second implementation of `ConnectionFactory` (an embedded chain, see
 * `#lib/embedded/index.js`), and extraction rather than a second copy is the whole
 * point - the fault injection, the two derived stores and the exact shape of
 * `EstablishedConnection` are things every world must get identically, or the
 * app behaves differently depending on which world it is pointed at.
 *
 * It stays synchronous for the reason the caller above documents: connecting
 * is user-interactive, so nothing here blocks on it.
 */
export function establishConnectionOn(options: {
	chainInfo: ConnectableChainInfo;
	deployments: DeploymentsStore;
	nodeURL?: string;
	targetStep: TargetStep;
	walletHost?: string;
	walletOnly: boolean;
	permissions?: PermissionDeclaration[];
	storagePrefix?: string;
	wallets?: WalletHandle<UnderlyingEthereumProvider>[];
	useCurrentAccount?: 'always' | 'whenSingle' | false;
	website?: string;
	/** See `ChainConnectionOptions.ownWallet`. */
	ownWallet?: WalletHandle<UnderlyingEthereumProvider>;
	/** See `EstablishedConnection.walletPrompts`. Defaults to true. */
	walletPrompts?: boolean;
}): EstablishedConnection {
	const {chainInfo} = options;

	const connection = createChainConnection(chainInfo, {
		nodeURL: options.nodeURL,
		targetStep: options.targetStep,
		walletHost: options.walletHost,
		walletOnly: options.walletOnly,
		permissions: options.permissions,
		storagePrefix: options.storagePrefix,
		wallets: options.wallets,
		useCurrentAccount: options.useCurrentAccount,
		website: options.website,
		ownWallet: options.ownWallet,
	});

	// Debug-only RPC fault injection: a runtime flag (exposed on the context as
	// `forceRpcFailure`) that makes every request fail while set. Wrapping the
	// provider means all clients below fail together, like a real outage.
	const forceRpcFailure = createRpcFaultFlag();
	const faultyProvider = wrapProviderWithFault(
		connection.provider,
		forceRpcFailure,
	);

	// viem wants a chain with rpc urls; a provider-backed one has none, and
	// nothing here reads them - every request goes through the transport below.
	const viemChain = chainInfo as ChainInfo;

	// Only a chain that makes blocks on demand has a clock (see ./chain-clock);
	// on every other the clients ask through `faultyProvider` itself. What reads
	// blocks as they are (the indexer, the observer) takes `connection.provider`.
	const chainClock = createChainClock(chainInfo);
	const provider = atPresentTime(
		faultyProvider,
		chainClock,
		askTimeOf(chainInfo, options.nodeURL),
	);

	const walletClient = createWalletClient({
		chain: viemChain,
		transport: custom(provider),
	});

	const publicClient = createPublicClient({
		chain: viemChain,
		transport: custom(provider),
		pollingInterval: pollingIntervalOf(chainInfo),
	}) as TypedPublicClient;
	keepChainClock(publicClient, chainClock);

	const account = derived<typeof connection, Account>(
		connection,
		($connection) => {
			return 'account' in $connection ? $connection.account.address : undefined;
		},
	);

	const signer = derived<typeof connection, OptionalSigner>(
		connection,
		($connection) => {
			return $connection.step === 'SignedIn'
				? {
						owner: $connection.account.address,
						address: $connection.account.signer.address,
						privateKey: $connection.account.signer.privateKey,
					}
				: undefined;
		},
	);

	return {
		connection,
		chainInfo: viemChain,
		walletClient,
		publicClient,
		account,
		signer,
		deployments: options.deployments,
		walletPrompts: options.walletPrompts ?? true,
		// WHAT THIS FACTORY ACTUALLY USED, reported back rather than assumed by
		// the caller. A world that did not take the app's url does not pass one
		// here, and then nothing downstream may broadcast to it. See
		// `EstablishedConnection.nodeURL` for the bug this is the fix for.
		nodeURL: options.nodeURL,
		forceRpcFailure,
	};
}
