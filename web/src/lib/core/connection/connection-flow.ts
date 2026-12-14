import {walletPrompts} from '@etherplay/connect';
import type {
	AnyConnectionStore,
	Connection,
	UnderlyingEthereumProvider,
	WalletInfo,
	WalletMechanism,
} from '@etherplay/connect';

/**
 * Connection-flow view helpers.
 *
 * These interpret the connection store's state for the flow UI. They are pure
 * (operate on the state snapshot) so the presentation logic is testable and out
 * of the .svelte file.
 */

/** The value emitted by the app's connection store (`$connection`). */
type ConnectionState = Connection<UnderlyingEthereumProvider>;

/**
 * One entry of `connection.pendingRequests`, as far as this app reads it.
 *
 * A DELIBERATE WIDENING of what used to be `readonly unknown[]`, taken when
 * @etherplay/connect 0.10.0 gave `PendingRequest` its `purpose` and `account`
 * fields. The loose version was right while the list was untrustworthy and the
 * app only ever counted it; now that the list survives a wallet-state rebuild,
 * the app reads the entries and says different words about them, so the shape
 * it reads should be the shape the typecheck enforces.
 *
 * THE TWO FIELDS ARE TYPED DIFFERENTLY ON PURPOSE, because a change to each
 * means something different here:
 *
 * - `kind` is the upstream union verbatim, so ADDING A KIND FAILS THIS BUILD.
 *   That is wanted: `outstandingRequestKind` returns those two values and the
 *   escape hatch says something materially different about each (a signature
 *   approved late is untidy, a transaction approved late moves funds). A third
 *   kind is a question nobody here has answered yet, and it should be answered
 *   deliberately rather than falling into whichever branch is last.
 * - `purpose` is `string`, NOT the upstream union, so ADDING A PURPOSE DOES
 *   NOT. The union is expected to grow, and a purpose only chooses flavour
 *   text: an unrecognised one falls back to `kind` (see `walletPromptCopy`),
 *   which is always safe. Pinning it here would turn every upstream addition
 *   into a build break in an app that would have coped fine.
 *
 * Both are optional, and `id` with them, because these are read out of a
 * request the caller made and a caller is not obliged to make one this layer
 * can read.
 */
export type PendingRequestSnapshot = {
	id?: string;
	kind?: 'transaction' | 'signature';
	/** WHY the library is asking, when the library is the one asking. */
	purpose?: string;
	/** WHO is expected to answer: the signer of a signature, a transaction's `from`. */
	account?: `0x${string}`;
};

/**
 * Structural subset of {@link ConnectionState} these helpers actually read.
 *
 * Deriving each field from the real union (rather than re-declaring loose
 * shapes) means a rename of `step`, `mechanism.type`/`.name`, or
 * `pendingRequests` upstream fails the typecheck here, while still letting
 * tests pass lightweight fixtures. The fields are `Partial` because
 * `mechanism`/`wallet` only exist on some steps of the union.
 *
 * `pendingRequests` SITS BESIDE `wallet`, NOT INSIDE IT, since
 * @etherplay/connect 0.11.0 moved it there and deprecated the mirror. That is
 * not a tidy-up to follow later: the list describes what the always-on wrapper
 * is holding, and the wrapper outlives any particular wallet state, so the
 * states that carry NO wallet are exactly the ones this app needed it in. A
 * bare `connect()` on a locked wallet rests on the wallet picker with
 * `wallet: undefined` while the user's wallet is still holding the transaction
 * that raised the flow, and reading the deprecated mirror there answers
 * `undefined` for a request that is very much outstanding.
 *
 * So `^0.11.0` in package.json is a FLOOR rather than a preference. Reading only
 * the new field is deliberate: accepting `state.pendingRequests ?? state.wallet
 * ?.pendingRequests` would restore the exact ambiguity this move removed, in
 * which an empty answer means either "nothing is outstanding" or "this state has
 * no wallet to ask". Against 0.10.0 the app therefore sees no wallet request at
 * all, and `e2e/tests/escape-hatch.e2e.ts` fails loudly rather than degrading.
 */
export type ConnectionStateSnapshot = Partial<
	Pick<ConnectionState, 'step'> & {
		pendingRequests: readonly PendingRequestSnapshot[];
		mechanism: Partial<{type: string; name: string; address: string}>;
		/** The wallets on offer, read for their `info` (see {@link activeWalletInfo}). */
		wallets: readonly {info: WalletInfo}[];
		wallet: Partial<{
			/** Which wallet this is, stamped by @etherplay/connect from the chosen handle. */
			info: WalletInfo;
			accountChanged: `0x${string}`;
			/**
			 * Pinned to the upstream union rather than widened to `string`, on the
			 * same reasoning as `kind`: each value names a different thing the user
			 * can DO about it, so a fourth is a decision somebody has to make rather
			 * than a label to fall through. Passing the real `Connection` here is
			 * what makes that a compile error.
			 */
			status: 'connected' | 'locked' | 'disconnected';
			unlocking: boolean;
			/** Whether the wallet is on another chain than the app's. */
			invalidChainId: boolean;
			/** Which chain prompt is up. See {@link chainSwitchCopy}. */
			switchingChain:
				'addingChain' | 'switchingChain' | 'grantingAccounts' | false;
		}>;
	}
>;

/**
 * THE GUARD `Partial` CANNOT GIVE ON ITS OWN, and the reason it is spelled out
 * rather than left implied by the snapshot above.
 *
 * The doc on {@link ConnectionStateSnapshot} claims that a rename upstream fails
 * the typecheck here. For `step` that is true, because it is `Pick`ed from the
 * real union. For the fields this app re-declares it was never true: every field
 * is optional, so the real `Connection` stays assignable to the snapshot after
 * upstream drops or renames one, and the app would simply read `undefined` for a
 * request the wallet is genuinely holding. Exactly the silence this whole module
 * exists to prevent, arriving through the type system instead of the store.
 *
 * `pendingRequests` cannot be `Pick`ed to fix that, because the real element
 * type has four required fields and the tests here pass deliberately partial
 * fixtures. So the shape is asserted separately, which catches BOTH failure
 * modes and costs nothing at runtime:
 *
 * - the field moving or being renamed makes the indexed access itself an error;
 * - a new `kind` makes the element no longer assignable, so `Assert<false>`
 *   errors. That is wanted, for the reason given on
 *   {@link PendingRequestSnapshot}: a third kind changes what the app must say
 *   about danger. A new `purpose` still passes, because it is typed `string`.
 */
type Assert<T extends true> = T;
type _PendingRequestsStillLiveOnTheConnection = Assert<
	ConnectionState['pendingRequests'] extends readonly PendingRequestSnapshot[]
		? true
		: false
>;

/** A wallet as exposed by the connection store's `wallets` array. */
type WalletInfoSnapshot = {info: {name: string; icon: string}};

/**
 * How the wallet-connect entry point should present itself.
 *
 * - `none`: no injected wallets detected, show the get-a-wallet fallback.
 * - `single`: exactly one wallet, show a single button that connects to it
 *   directly (no intermediate picker).
 * - `list`: several wallets and the wallet list is the ONLY content of the
 *   modal (wallet-only auth): show the list directly. An intermediate
 *   "Connect a Wallet" button would be pure indirection here.
 * - `collapsed`: several wallets sharing the modal with other sign-in options
 *   (e.g. the email input under hosted sign-in): show one button that opens
 *   the wallet picker, so the list does not drown the other options.
 */
export type WalletEntryMode = 'none' | 'single' | 'list' | 'collapsed';

export function walletEntryMode(
	wallets: readonly WalletInfoSnapshot[],
	hasOtherSignInOptions: boolean,
): WalletEntryMode {
	if (wallets.length === 0) return 'none';
	if (wallets.length === 1) return 'single';
	return hasOtherSignInOptions ? 'collapsed' : 'list';
}

/**
 * The account a sign-in should actually use.
 *
 * The library records the account chosen at connect time in
 * `mechanism.address`, but if the user swaps their active account in the wallet
 * UI while sitting on the confirm screen, the new account is surfaced as
 * `wallet.accountChanged` (the mechanism address stays stale). Signing without
 * adopting the change would sign with the OLD account. This returns the account
 * the UI should display and adopt: the swapped-to account when present,
 * otherwise the originally connected one.
 */
export function resolveSignInAddress(
	state: ConnectionStateSnapshot,
): `0x${string}` | undefined {
	return (
		state.wallet?.accountChanged ??
		(state.mechanism?.address as `0x${string}` | undefined)
	);
}

/**
 * WHETHER THE WALLET CAN ANSWER ANYTHING RIGHT NOW.
 *
 * A locked wallet keeps `step: 'WalletConnected'`, so every
 * `isTargetStepReached` check in this app reads it as connected and it renders
 * exactly like a working one. Measured, not assumed: with a transaction parked
 * and the wallet locked, the navbar showed a balance and the page offered no
 * Connect button, no Unlock, and no hint that anything was wrong, while the
 * wallet-action modal told the user to approve a request their locked wallet was
 * not showing them. That is the same false instruction as "confirm in your
 * wallet" during a silent dispatch, arriving from the other side.
 *
 * `unlocking` is a state of its own rather than a flag on `locked`, because a
 * control that stays live during it invites a second `unlock()` that does
 * nothing, and one that simply vanishes reads as the app having lost interest.
 *
 * `disconnected` is deliberately NOT treated as locked. It means the wallet has
 * revoked this site rather than gone to sleep, and the remedy is a fresh connect
 * (a permission prompt), not an unlock (a password prompt). Offering the wrong
 * one of those is a dead end the user cannot tell from a broken app.
 */
export type WalletLockState = 'unlocked' | 'locked' | 'unlocking';

export function walletLockState(
	state: ConnectionStateSnapshot,
): WalletLockState {
	if (state.wallet?.status !== 'locked') return 'unlocked';
	return state.wallet.unlocking ? 'unlocking' : 'locked';
}

/**
 * The words for a chain switch, which is TWO prompts rather than one, and on
 * MetaMask with #47773 a third after an add: the account grant
 * (`'grantingAccounts'`, see {@link networkModalOpen}).
 *
 * A wallet that has never seen this chain is asked to ADD it before it can be
 * asked to switch, and those are different questions: adding writes a network
 * the user keeps, switching just moves. `wallet.switchingChain` publishes which
 * one is up (`'addingChain'` or `'switchingChain'`) precisely so an app can say
 * so, and @etherplay/connect 0.11.2 documents that a consumer wording them the
 * same way asks the user to approve something other than what the wallet is
 * showing them.
 *
 * This app said "Switching..." for both, and the same sentence about approving
 * "the network switch" while the wallet was in fact offering to add a network.
 * Same class of untruth as telling someone to confirm a request in a wallet that
 * has not been asked, arriving from a third direction.
 */
export type ChainSwitchCopy = {
	/** The modal's title. */
	title: string;
	/** The modal's description, under the title. */
	description: string;
	/** The action button's label. */
	action: string;
	/** What to expect from the wallet, under the button. */
	hint: string;
	/** Whether a prompt is up, so the controls should be inert. */
	busy: boolean;
};

export function chainSwitchCopy(
	state: ConnectionStateSnapshot,
): ChainSwitchCopy {
	const network = {
		title: 'Switch Network Required',
		description: 'This app requires connection to a different network',
	};
	if (state.wallet?.switchingChain === 'grantingAccounts') {
		// @etherplay/connect 0.22.0, for MetaMask since 13.55
		// (MetaMask/metamask-extension#47773): a network the site added while
		// connected gets no account, so the library asks the user to connect the
		// site again and the wallet shows its CONNECT screen, not a network one.
		// Refusing it leaves sends on this network failing until the user
		// disconnects the site in the wallet and connects again.
		return {
			title: 'Allow Your Account On This Network',
			description:
				'Your wallet added the network but has not given this site your account on it yet',
			action: 'Waiting for your wallet...',
			hint: 'Your wallet is asking you to let this site use your account on this network (it shows its connect screen again).',
			busy: true,
		};
	}
	if (state.wallet?.switchingChain === 'addingChain') {
		return {
			...network,
			action: 'Adding network...',
			hint: 'Your wallet has not seen this network before, so it is asking you to add it first.',
			busy: true,
		};
	}
	if (state.wallet?.switchingChain === 'switchingChain') {
		return {
			...network,
			action: 'Switching...',
			hint: 'Your wallet is asking you to approve the network switch.',
			busy: true,
		};
	}
	return {
		...network,
		action: 'Switch Network',
		// Hedged, because nothing has been asked yet and a wallet already on this
		// network may not prompt at all.
		hint: 'Your wallet might prompt you to approve the network switch.',
		busy: false,
	};
}

/**
 * Whether the network modal is up: while a wallet connection is on another
 * chain than the app's, AND while any chain prompt is in flight, the account
 * grant included (`grantingAccounts`, @etherplay/connect 0.22.0). The library
 * publishes that one after the switch, when `invalidChainId` is already false,
 * and keeps `addingChain` until then (through its probe for MetaMask #47773),
 * so a condition on the chain alone closed the modal just as the wallet's
 * connect screen came up, with nothing in the app saying why. A wallet that
 * does not need the grant (a fixed MetaMask, any other wallet) is asked
 * nothing more, and the modal closes once the switch settles.
 *
 * `targetStepReached` is the connection's own `isTargetStepReached(state)`.
 */
export function networkModalOpen(
	state: ConnectionStateSnapshot,
	targetStepReached: boolean,
): boolean {
	if (!targetStepReached || state.mechanism?.type !== 'wallet') return false;
	return !!state.wallet?.invalidChainId || !!state.wallet?.switchingChain;
}

/**
 * Whether the user swapped their active wallet account while on the confirm
 * screen (so the UI can hint that the shown account changed).
 */
export function hasSwappedAccount(state: ConnectionStateSnapshot): boolean {
	return state.wallet?.accountChanged !== undefined;
}

/**
 * Whether the account-choice step (`ChooseWalletAccount`) should be rendered
 * as a combined "choose + confirm sign in" modal instead of the plain picker.
 *
 * When the connection targets a signature step ('SignedIn'), the plain picker
 * would be immediately followed by the confirm-sign-in screen, asking the user
 * to confirm the account they JUST chose. Combining the two removes that
 * redundant step. When the target is 'WalletConnected' (wallet-only auth,
 * no signature), picking an account IS the last step, so the plain picker
 * stays. Mirrors the confirm modal's own `targetStep !== 'WalletConnected'`
 * condition.
 */
export function combinesAccountChoiceWithSignIn(connection: {
	targetStep: string;
}): boolean {
	return connection.targetStep !== 'WalletConnected';
}

/**
 * The account the combined choose+sign-in modal should currently highlight.
 *
 * Follows the wallet's active account (`accounts[0]`) until the user
 * explicitly picks a row (`userChoice`). A user choice that is no longer in
 * the list (account disconnected in the wallet UI) falls back to the wallet's
 * active account rather than pointing at something unselectable.
 */
export function effectiveAccountSelection(
	accounts: readonly `0x${string}`[],
	userChoice: `0x${string}` | undefined,
): `0x${string}` | undefined {
	if (
		userChoice &&
		accounts.some((a) => a.toLowerCase() === userChoice.toLowerCase())
	) {
		return userChoice;
	}
	return accounts[0];
}

/** Minimal connection-store surface the sign-in action needs. */
type SignInConnection = Pick<
	AnyConnectionStore<UnderlyingEthereumProvider>,
	'subscribe' | 'connectToAddress' | 'requestSignature'
>;

/**
 * Adopt `address` as the connected account, then request the sign-in
 * signature, as a single user action.
 *
 * Used by the combined choose+sign-in modal (from `ChooseWalletAccount`) and
 * by the swap-adoption path on the confirm screen. `connectToAddress` is
 * fire-and-forget, so we observe the store until it settles on
 * `WalletConnected` for `address` before requesting the signature. Rejects if
 * the flow is cancelled or times out; the caller decides how to surface that
 * (typically by falling back to the confirm screen).
 */
export async function signInToAccount(
	connection: SignInConnection,
	address: `0x${string}`,
): Promise<void> {
	connection.connectToAddress(address);
	await waitForConnected(connection, address);
	// ALREADY SIGNED IN AS IT: an account signed in earlier in this tab is
	// restored by the connection itself (`rememberSignedInAccounts`, see
	// ./remote), straight from WalletConnected to SignedIn, so there is nothing
	// left to sign, and asking would throw on the SignedIn step.
	if (isSignedInAs(readConnection(connection), address)) return;
	await connection.requestSignature();
}

/** Whether the connection is signed in as `address`. */
function isSignedInAs(state: ConnectionState, address: string): boolean {
	return (
		state.step === 'SignedIn' &&
		(
			state as {account?: {address?: string}}
		).account?.address?.toLowerCase() === address.toLowerCase()
	);
}

/**
 * Sign in from the confirm screen with a single user action.
 *
 * If the user swapped their active wallet account (so `accountChanged` is set),
 * pressing Sign In should count as confirming that account: adopt it via
 * `connectToAddress`, wait for the store to settle back on `WalletConnected`
 * with the new address (and the swap flag cleared), then request the signature,
 * without a second click. If no swap happened, request the signature directly.
 *
 * `connectToAddress` is fire-and-forget (returns void), so we observe the store
 * to know when the adopted account is ready to sign.
 */
export async function signInAdoptingSwap(
	connection: SignInConnection,
): Promise<void> {
	const state = readConnection(connection);
	// Already signed in (a remembered account restored by the connection, see
	// signInToAccount): nothing to sign.
	if (state.step === 'SignedIn') return;
	const swappedTo = state.wallet?.accountChanged;

	if (!swappedTo) {
		await connection.requestSignature();
		return;
	}

	await signInToAccount(connection, swappedTo);
}

/** Read the current value of the connection store synchronously. */
function readConnection(connection: SignInConnection): ConnectionState {
	let current!: ConnectionState;
	connection.subscribe((v) => {
		current = v;
	})();
	return current;
}

/**
 * Resolve once the store is back on `WalletConnected` for `address` with no
 * pending swap, i.e. the adopted account is ready to be signed with, or already
 * SignedIn as it (a remembered account the connection restored). Rejects if
 * the flow leaves the wallet-connected path (e.g. cancelled) or on timeout.
 */
function waitForConnected(
	connection: SignInConnection,
	address: `0x${string}`,
	timeoutMs = 15_000,
): Promise<void> {
	return new Promise((resolve, reject) => {
		let settled = false;
		// May be reassigned by subscribe(); guarded so a synchronous first emission
		// (which can settle before subscribe() returns) doesn't touch it too early.
		let unsubscribe: (() => void) | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;

		const finish = (fn: () => void) => {
			if (settled) return;
			settled = true;
			if (timer) clearTimeout(timer);
			unsubscribe?.();
			fn();
		};

		timer = setTimeout(
			() =>
				finish(() =>
					reject(new Error('timed out adopting the swapped account')),
				),
			timeoutMs,
		);

		unsubscribe = connection.subscribe((v) => {
			if (
				(v.step === 'WalletConnected' &&
					v.wallet?.accountChanged === undefined &&
					v.mechanism?.address?.toLowerCase() === address.toLowerCase()) ||
				isSignedInAs(v, address)
			) {
				finish(resolve);
			} else if (
				v.step === 'Idle' ||
				v.step === 'MechanismToChoose' ||
				v.step === 'WalletToChoose'
			) {
				finish(() => reject(new Error('sign-in cancelled')));
			}
		});

		// If the subscriber settled synchronously before assignment above, tidy up.
		if (settled) unsubscribe?.();
	});
}

/**
 * The `info` of the wallet the flow is about, if it is about one.
 *
 * Once a wallet state exists, @etherplay/connect stamps the chosen handle's
 * `info` on it, so that is read first. Before then (waiting for the wallet to
 * answer the connection request, `wallet` is still undefined) the mechanism
 * only carries the wallet's name, and the same handle is looked up in the
 * offered `wallets` by that name. That is the connection naming its own
 * handle, not the app naming a wallet it knows about.
 */
export function activeWalletInfo(
	state: ConnectionStateSnapshot,
): WalletInfo | undefined {
	if (state.mechanism?.type !== 'wallet') return undefined;
	// A wallet state with no `info` is the library saying it cannot tell which
	// handle this provider is: "not known", which must read as "prompts". Only
	// when there is no wallet state at all is the name a fair way in.
	if (state.wallet) return state.wallet.info;
	const name = state.mechanism.name;
	if (name === undefined) return undefined;
	return state.wallets?.find((w) => w.info.name === name)?.info;
}

/**
 * The wallet in use never prompts: it declared `info.autoApproves`, which the
 * burner wallet (@etherkit/burner-wallet 0.2.2 and later) and any wallet the
 * app constructs with its own key can do.
 *
 * Read through `walletPrompts`, so the default lives in the library: a wallet
 * that says nothing, or one this cannot identify, is assumed to prompt. Not
 * while no wallet has been picked yet (`Idle`, `MechanismToChoose`): a request
 * there belongs to no wallet the user chose, so nothing is known to be silent.
 *
 * It replaces a match on the name "Burner Wallet". Since @etherplay/connect
 * 0.17 the library already announces no pending request for such a wallet;
 * what this still decides is the app's own signal (a dispatch in flight, see
 * `shouldPromptForWalletAction`), which knows nothing about who signs.
 */
export function walletAutoApproves(state: ConnectionStateSnapshot): boolean {
	if (state.step === 'Idle' || state.step === 'MechanismToChoose') return false;
	const info = activeWalletInfo(state);
	return info !== undefined && !walletPrompts(info);
}

/**
 * Whether a dismissal (clicking away, or escape) should be honoured.
 *
 * NOT WHILE THE WALLET IS THINKING. A wallet opens in its own window and takes
 * the focus; the first click back on the page lands outside whatever dialog is
 * up, which a dialog reads as "close me". Cancelling a connection at that
 * moment throws away a request the user has already started answering, and the
 * only symptom is that the flow silently stops.
 *
 * AND NOT WHEN A REQUEST IS OUTSTANDING, which is the clause that carries the
 * real risk. The app cannot withdraw a request the wallet already has. Tearing
 * the flow down here only makes the APP forget; the request is still sitting in
 * the wallet, and the user may approve it minutes later. For a signature or an
 * account request that is merely untidy, but the same predicate guards steps
 * that can have a transaction outstanding, and there it was dangerous: the
 * transaction landed and the app never recorded it, so anything waiting to be
 * resolved against it (a commit expecting its reveal) could no longer be. A
 * broadcast is now filed into the data of the account that sent it, connected
 * or not (`account/AccountData.ts`), but cancelling under a request the user is
 * still answering is still wrong, and the app forgets a request only when the
 * user stops waiting for it (`escapable` in ./wallet-activity).
 *
 * So these steps deliberately offer NO app-side cancel, and that is a real
 * trade rather than an oversight. What they DO offer is the escape hatch
 * (`offersEscapeHatch` in ./wallet-activity), which is a different thing: it
 * tells the user the request is still with their wallet and the app cannot
 * recall it, instead of pretending to undo it.
 *
 * The steps that ARE dismissable are the ones merely waiting on the user inside
 * the app (choosing a wallet or an account, confirming a sign-in), where
 * clicking away means what it says.
 */
export function canDismissConnection(state: ConnectionStateSnapshot): boolean {
	return (
		state.step !== 'WaitingForWalletConnection' &&
		state.step !== 'WaitingForSignature' &&
		state.step !== 'PopupLaunched' &&
		!hasPendingWalletRequest(state)
	);
}

/**
 * Whether to show the "confirm the request in your wallet" prompt: there is a
 * pending wallet request, and the wallet in use is not one that never prompts.
 */
export function hasPendingWalletRequest(
	state: ConnectionStateSnapshot,
): boolean {
	return (state.pendingRequests?.length ?? 0) > 0 && !walletAutoApproves(state);
}

/**
 * The wallet a connection attempt is waiting on, or `undefined` when the state
 * is not an attempt that names one.
 *
 * A failed attempt rests on `MechanismToChoose` / `WalletToChoose` / `Idle`,
 * none of which says which wallet it was waiting on, so "Try again" on the
 * failure modal would otherwise send the user back to the picker. The flow
 * remembers the last answer this gives (`WaitingForWalletConnection` is the
 * one step that names the wallet) and hands it to
 * {@link retryWalletConnection}.
 */
export function walletBeingConnected(
	state: ConnectionStateSnapshot,
): string | undefined {
	return state.step === 'WaitingForWalletConnection'
		? state.mechanism?.name || undefined
		: undefined;
}

/**
 * "Try again" on the failure modal: clear the resting error and connect to the
 * same wallet once more. With no wallet remembered, an ordinary wallet connect,
 * which offers the picker.
 *
 * Fire-and-forget like every other connect the flow starts: the outcome lands
 * on the store, which is what the modals render, and a second failure rests
 * there again with its own reason.
 */
export function retryWalletConnection(
	connection: Pick<
		AnyConnectionStore<UnderlyingEthereumProvider>,
		'clearError' | 'connect'
	>,
	walletName: string | undefined,
): void {
	connection.clearError();
	const mechanism: WalletMechanism<string | undefined, undefined> = walletName
		? {type: 'wallet', name: walletName}
		: {type: 'wallet'};
	connection.connect(mechanism).catch(() => {
		// Rests on the connection with its reason; nothing to add here.
	});
}

/**
 * Whether the wallet / mechanism pickers may open.
 *
 * They WAIT FOR THE FAILURE MODAL. A failed attempt rests on the very steps the
 * pickers open on (`MechanismToChoose` / `WalletToChoose`), and both modals
 * opened together put the picker over the failure: its text could not be read
 * and its buttons could not be clicked (QA F24). Dismiss or Try again clears
 * the error, and the picker (or the retried attempt) takes over.
 */
export function pickerMayOpen(
	state: ConnectionStateSnapshot,
	failureShown: boolean,
): boolean {
	return (
		(state.step === 'WalletToChoose' || state.step === 'MechanismToChoose') &&
		!failureShown
	);
}
