import type {Account, CustomTransport} from 'viem';
import type {Readable} from 'svelte/store';
import type {BalanceStore} from '#lib/core/connection/balance.js';
import type {GasFeeStore} from '#lib/core/connection/gasFee.js';
import type {RpcHealthStore} from '#lib/core/connection/rpcHealth.js';
import type {NonceCacheStore} from '#lib/core/connection/nonce-cache-store.js';
import type {ChainResetStore} from '#lib/core/connection/chain-reset.js';
import type {OfflineStore} from '#lib/core/connection/offline.js';
import type {
	AccountStore,
	ChainConnection,
	ChainInfo,
	DeploymentsStore,
	TypedPublicClient,
} from '#lib/core/connection/types.js';
import type {ExecutorStore} from '#lib/core/connection/executor.js';
import type {SenderRegistry} from '#lib/core/connection/senders.js';
import type {TxSource} from '#lib/core/connection/tx-source.js';
import type {TrackedWalletClientAutoPopulate} from '@etherkit/viem-tx-tracker';
import type {
	MultiAccountDataStore,
	TransactionMetadata,
} from '#lib/account/AccountData.js';
import type {AppMembers} from '#app-specific';
import type {ClockStore} from '#lib/core/clock/index.js';
import type {TransactionObserver} from '@etherkit/tx-observer';
import type {BalanceCheckStore} from '#lib/core/transaction/balance-check-store.js';
import type {AutoAccount} from '#lib/core/auto-account/index.js';
import type {DeviceLink} from '#lib/core/device-link/index.js';
import type {AccountCannotSendStore} from '#lib/core/transaction/account-cannot-send-store.js';
import type {ErrorDetailsStore} from '#lib/core/transaction/error-details-store.js';
import type {InFlightLedger} from '#lib/core/transaction/in-flight-store.js';
import type {NavigationService} from '#lib/core/navigation/index.js';
import type {OverlayRegistry} from '#lib/core/ui/overlay/index.js';

/**
 * TrackedWalletClient with chain info from deployments.
 * This allows writeContract calls to have optional `chain` parameter
 * since the client already has a chain associated.
 *
 * `TxSource` is the LAST type argument, which is where the tracker appended it
 * (`TrackedWalletClientAutoPopulate<TMetadata, TTransport, TChain, TAccount,
 * TSource>`). On `TrackedTransaction` it is the SECOND, since that type has no
 * transport or chain to name. Getting the two the wrong way round type-checks
 * for a while and then fails somewhere unrelated, so it is worth saying once.
 */
export type WalletClient = TrackedWalletClientAutoPopulate<
	TransactionMetadata,
	CustomTransport,
	ChainInfo,
	Account | undefined,
	TxSource
>;

export type Clock = ClockStore;

export type TxObserverDebugState = {
	processCount: number;
	lastProcessTime: number | null;
	isLeader: boolean;
};

export type TxObserverDebugStore = Readable<TxObserverDebugState>;

/**
 * The app context: the framework's members, and the app's.
 *
 * The app's half is `AppMembers` from `#app-specific` (see web/package.json), so
 * this file names no app type: a framework file reading `Context` compiles
 * against whichever app the alias points at, and the app's own code still sees
 * its members fully typed. It used to name the greeting demo's two stores here,
 * and every descendant whose app was not the demo edited this file to say so.
 */
export type Context = CoreContext & AppMembers;

/** Everything in the context that is true of any app on this template. */
export type CoreContext = {
	/**
	 * Set when the app cannot run at all, with the reason to show the user
	 * (illegal env combination, or a `?burner=true` that cannot be honoured).
	 * A store rather than a throw: construction has to succeed on the server
	 * too, and the param-derived case is only knowable in the browser. The
	 * layout renders the init-error screen whenever this holds a message.
	 * See ADR-0002 (`work` branch).
	 */
	fatal: Readable<string | undefined>;
	/**
	 * Whether this context describes the app's OWN world (its chain, the one it
	 * was built against) or a world BESIDE it: a context built with its own
	 * `establishConnection`, such as the offline world's chain in the tab, whose
	 * account the tab generated. Services kept per account outside the chain
	 * (push notifications, messaging) have nothing to offer such an account, so
	 * an app builds them for its own world only, and a page rendered in a world
	 * beside it leaves their UI out (demo-fixes DF19a).
	 */
	ownWorld: boolean;
	gasFee: GasFeeStore;
	/**
	 * Balance of the authenticated account: what `accountExecutor` spends.
	 *
	 * Named for whose it is rather than for the role it plays, so a call site
	 * that named the executor it sends from names the matching balance and the
	 * two cannot drift apart.
	 */
	accountBalance: BalanceStore;
	rpcHealth: RpcHealthStore;
	/**
	 * Wallet nonce-cache detection (on a local dev chain id with a node to compare
	 * the wallet with, see `resolveNonceNodes`; a no-op store otherwise).
	 * Signals when the connected wallet's cached pending nonce is AHEAD of the
	 * node, which strands transactions after a local node restart. The UI shows a
	 * banner telling the user to reset/clear the account in their wallet.
	 */
	nonceCache: NonceCacheStore;
	/**
	 * A local dev chain reset under the same chain id (its genesis changed since
	 * this browser last saw it), for a notice shown BEFORE a browser wallet signs
	 * with its stale cached nonce. Only on a local dev id and only to a wallet
	 * that prompts; acknowledged once per reset. See core/connection/chain-reset.
	 */
	chainReset: ChainResetStore;
	/** Refresh every chain read (onchain state, gas, balances) at once. */
	refreshChainData: () => void;
	/**
	 * Whether the app has an RPC of its own (PUBLIC_NODE_URL or a chain rpcUrl).
	 * When false, the app reaches the chain only through the connected wallet, so
	 * chain-data fetching waits for a wallet connection and the UI explains this
	 * instead of reporting a failing RPC.
	 */
	hasAppRpc: boolean;
	/**
	 * Whether the app can read the chain right now (has its own RPC, or the
	 * wallet is connected and supplies one). UI gates onchain fetches on this and
	 * shows a "connect to load" state instead of firing calls that would fail.
	 */
	canReadChain: Readable<boolean>;
	/**
	 * Debug-only runtime flag: setting it makes all RPC requests fail (and
	 * clearing it lets them succeed again), to exercise the RPC-health / retry UI.
	 * Reachable from the console via `context.forceRpcFailure.set(true|false)`.
	 */
	forceRpcFailure: import('svelte/store').Writable<boolean>;
	offline: OfflineStore;
	connection: ChainConnection;
	/**
	 * Tracked wallet client that wraps the underlying viem WalletClient.
	 * Supports optional `metadata` field on writeContract/sendTransaction for tracking.
	 */
	walletClient: WalletClient;
	/**
	 * Sends from the AUTHENTICATED ACCOUNT, with a wallet prompt. Prefer it over
	 * `walletClient` for sending: it resolves the `from` address and client
	 * together, and reports when the connected account cannot send at all.
	 */
	accountExecutor: ExecutorStore;
	/**
	 * EVERY route this app can send from, and reopen.
	 *
	 * The list a stuck transaction is replaced through: it is looked up by the
	 * route recorded on the transaction, not by searching for an address among
	 * whichever executors happen to be connected. A route that can send and is
	 * not registered here can never replace its own transactions, which is a
	 * silent failure, so register a sender in the same change that adds a way to
	 * send. See core/connection/senders.
	 */
	senders: SenderRegistry;
	/** Notice shown when the connected account cannot send. */
	accountCannotSend: AccountCannotSendStore;
	/** Full transaction-error text shown on demand (the toast shows a summary). */
	errorDetails: ErrorDetailsStore;
	publicClient: TypedPublicClient;
	account: AccountStore;
	deployments: DeploymentsStore;
	accountData: MultiAccountDataStore;
	clock: Clock;
	txObserver: TransactionObserver;
	txObserverDebug: TxObserverDebugStore;
	balanceCheck: BalanceCheckStore;
	/**
	 * The account this app gives its players, on a chain whose money is worth
	 * nothing (`PUBLIC_AUTO_ACCOUNT`), and how far making it ready has come.
	 * Undefined where the setting is empty. `givesAccount` is what a page reads to
	 * leave out what is only about a wallet: false for an app whose players sign
	 * in themselves, and are only made ready; `isGuest`, whether one of those plays
	 * as a guest. Sends need no call to it: the connection's
	 * `ensureConnected()` does it. See core/auto-account.
	 */
	autoAccount: AutoAccount | undefined;
	/**
	 * Continuing on another device as the player this browser was given, by a
	 * private link, and as the other players it has. Undefined where players bring
	 * their own account and are no guests, and for an app that offers none of it (`DEVICE_LINK`, see
	 * ./device-link.ts). See core/device-link.
	 */
	deviceLink: DeviceLink | undefined;
	/**
	 * Transaction requests handed to the wallet whose fate the app has not seen.
	 *
	 * Recorded BEFORE dispatch and reconciled by nonce afterwards, so the window
	 * between asking a wallet to send and hearing back stops being a window in
	 * which the app believes nothing happened. Until reconciled the outcome is
	 * UNKNOWN, never failed and never rejected: the app must not record a
	 * rejection it did not observe. See ADR-0004 (`work` branch).
	 */
	inFlight: InFlightLedger;
	/**
	 * Where the app is, and the history entries it owns. Inert until the
	 * framework adapter (`#lib/kit`) attaches a driver in the browser, so this is
	 * constructible on the server like everything else here (ADR-0002).
	 */
	navigation: NavigationService;
	/**
	 * View overlays: the ones whose visibility IS their state. Closing them on a
	 * route change and giving back their history entries happens here, once, so
	 * no feature has to remember to. System overlays (visibility derived from
	 * domain state) are not registered and are deliberately untouched.
	 * See ADR-0004 (`work` branch).
	 */
	overlays: OverlayRegistry;
};
