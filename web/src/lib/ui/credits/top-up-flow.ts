import {get, writable, type Readable} from 'svelte/store';
import {
	formatAmount,
	offerAmount,
	spendableBalance,
	readSendable as readSendableFrom,
	type BalanceReader,
	type Sendable,
} from '#lib/core/funding/index.js';
import {
	formatCredits,
	toCredits,
	topUpAmount,
	type CreditsConfig,
} from '#lib/core/connection/credits.js';
import {
	isUserRejectionError,
	justFundedOn,
	type JustFunded,
} from '#lib/core/transaction/index.js';
import type {FaucetClaimDeps} from '#lib/core/ui/faucet/faucet-actions.js';
import type {Context} from '#lib/context/types.js';
import {isRegistered} from '#lib/onchain/delegation.js';
import {
	chooseRegistrationRoute,
	reauthoriseExplanation,
	registrationRequest,
	sameAddress,
	type DelegationCredential,
	type DelegationTarget,
	type RegistrationRoute,
} from '#lib/ui/delegation/registration.js';
import {
	delegationAccountOf,
	fetchDelegation,
	signsWithoutPrompt,
	submitRegistration,
	type DelegationAccount,
} from '#lib/ui/delegation/register-delegate.js';
import {
	ensureCanSignAs,
	type SignableConnection,
} from '#lib/core/connection/ensure-can-sign.js';
import {
	connectionRefusal,
	isUserDecision,
	refusalExplanation,
} from '#lib/core/connection/refusal.js';
import {
	fundAddress,
	fundSignerFromAccount,
	getCredits,
	type GetCreditsResult,
} from './get-credits';
import {signerAccountOf, topUpPurpose} from './credits-view';
import {errorDetails} from './error-details';
import {authorisationPurpose, type FundingPurpose} from './funding-purpose';
import {consentBullets} from '#lib/ui/delegation/grant.js';
// Was a private copy here. It came up to `core/connection/remote` next to
// `PaymentRail` when the insufficient-funds modal needed the same answer, and
// two copies of "who is the payer right now" is exactly the duplication that
// lets one of them go stale.
import {payerAddressOf} from '#lib/core/connection/remote.js';
import {
	availablePaymentMethods,
	paymentMethods,
	NO_PAYMENT_METHOD_EXPLANATION,
	type PaymentMethod,
	type PaymentMethodId,
} from '#lib/core/funding/index.js';

// The funding arithmetic and the payer set are re-exported rather than defined
// here: they moved to `core/funding` so that a descendant paying for something
// else can reuse them without reaching into this flow (see its README). This
// file keeps the parts that know what a top-up IS.
export {formatAmount, spendableBalance};

/**
 * Topping up the in-app balance, as one flow rather than three buttons.
 *
 * What the user wants is "let me play"; what that takes is a way to pay, some
 * money behind it, and a transfer. The old UI exposed the pieces as controls
 * sitting next to each other, so the user had to know which one their situation
 * called for. They are steps, so this walks them: choose how to pay, connect
 * whatever that needs, and if the payer has nothing to send, offer the faucet
 * first and come back to the transfer once the money lands.
 *
 * THE FIRST TOP-UP IS ALSO THE REGISTRATION. The registry only accepts a
 * greeting on the account's behalf from an address the account has authorised,
 * and both register entry points take a `payee` that forwards `msg.value`. So a
 * signer that is not yet a delegate is registered AND funded in one
 * transaction, which is the whole reason that parameter exists: a freshly
 * derived signer holds nothing, and an address that cannot pay for gas cannot
 * do the thing it was just authorised to do. Folding it in here rather than
 * bolting a second flow alongside keeps that one transaction one flow.
 *
 * ONE flow object for the whole app, held in the context, because it is driven
 * from three places: the account panel, the insufficient-funds modal when the
 * signer is the account that cannot pay, and the demo's Send when the signer is
 * not yet a delegate. Two independent copies would let the user open a second
 * top-up on top of one already running.
 *
 * The amount is not asked for. A game's top-up is a fixed purchase (see the
 * seam in ./get-credits), so this mirrors that: the flow works out the most it
 * can send and sends that, which also means there is no form to get wrong.
 */

/**
 * Ceiling for one top-up when the chain does not price an action in credits.
 *
 * A ceiling, not a target: less is sent when the payer holds less. It exists
 * because "send everything the payer has" is the wrong default for a wallet
 * that is not dedicated to this app, and because a signer only ever spends gas,
 * so a large balance parked in it is money the user cannot easily get back.
 */
export const DEFAULT_TOP_UP_CEILING = 10_000_000_000_000_000n; // 0.01 native

/**
 * Gas to keep back for a registration, which is a contract call rather than a
 * plain transfer.
 *
 * One figure for both register entry points. They differ (recovering a
 * signature costs more than not having one), but this is a RESERVE, it already
 * carries the safety multiplier below, and being generous costs the user a
 * slightly smaller first top-up while being short costs them a transaction that
 * cannot be sent.
 *
 * For the dearest chain, whatever this one is: 224,636 measured where new state
 * costs what it does since Glamsterdam (139,000 before).
 */
export const REGISTRATION_GAS = 250_000n;

/**
 * Gas to keep back for a plain top-up: a transfer that may create the account it
 * pays, since a signer's first top-up is what brings it to the chain.
 *
 * For the dearest chain too: 204,600 measured on Sepolia since Ethereum's
 * Glamsterdam upgrade (21,000 before, whoever it pays). Too low, and
 * "everything the payer has" is an amount the payer cannot send.
 */
export const TOP_UP_GAS = 210_000n;

/**
 * The most one top-up is worth, before the payer's balance is considered.
 *
 * With credits configured this is the price of one top-up, so the fixed-price
 * meaning of "a top-up" survives. Without it there is no unit to price anything
 * in, so it falls back to the constant above.
 */
export function topUpCeiling(credits: CreditsConfig | undefined): bigint {
	return credits ? topUpAmount(credits) : DEFAULT_TOP_UP_CEILING;
}

/**
 * What this payer will actually send, right now.
 *
 * The lower of what a top-up is worth and what the payer can send. Taking the
 * minimum is what makes the faucet enough: a freshly fauceted payer holds
 * exactly the faucet's amount, and this lands under it by the cost of the
 * transfer instead of attempting a fixed price the payer cannot cover.
 *
 * A THIN WRAPPER over `offerAmount`, which is the same rule with the price as a
 * plain number. What is left here is the only part that knows about credits:
 * turning a `CreditsConfig` into that number. A descendant pricing something
 * else calls `offerAmount` directly and never meets `CreditsConfig` at all.
 */
export function maxTopUp(params: {
	balance: bigint;
	maxFeePerGas: bigint;
	credits: CreditsConfig | undefined;
	gas?: bigint;
}): bigint {
	return offerAmount({
		balance: params.balance,
		maxFeePerGas: params.maxFeePerGas,
		gas: params.gas,
		ceiling: topUpCeiling(params.credits),
	});
}

/**
 * Steps, in the order a user meets them.
 *
 * `empty` is the faucet step: the payer cannot send anything, so the transfer
 * cannot be the next thing that happens. `consent` is the explanation shown
 * before the wallet asks for a signature handing this browser authority over
 * the account, so what appears in the wallet is not the first they hear of it.
 */
export type TopUpPhase =
	| 'idle'
	/** Working out who can pay, before anything is offered. */
	| 'preparing'
	/** The set of payment methods, for the user to pick from. */
	| 'choosing'
	/** Nothing here can work, with an honest explanation of why. */
	| 'unavailable'
	/**
	 * The credential that would have authorised this browser is missing or
	 * spent, and the remedy is to sign in again - which is where credentials are
	 * minted. Its own step because the action differs from every other one here:
	 * nothing is paid, and what happens next is an authentication.
	 */
	| 're-authorise'
	/** Waiting for that sign-in to come back. */
	| 'signing-in'
	| 'connecting'
	| 'empty'
	| 'claiming'
	/**
	 * What this will cost and, when it also authorises this browser, what that
	 * means. ONE step: the explanation belongs immediately before the wallet
	 * opens, and that is exactly where the confirm button already is, so making
	 * it a step of its own only added a click between reading and acting.
	 */
	| 'ready'
	| 'sending'
	/** Stopped before there was anything to act on, e.g. no payer connected. */
	| 'failed';

export type TopUpState = {
	phase: TopUpPhase;
	/**
	 * What this payment is FOR, in the words of whoever opened the flow.
	 *
	 * Held in the state rather than passed to the component, because the dialog
	 * is one long-lived instance driven by this store: it renders whichever run
	 * is open, so the run has to carry its own words. Survives every step of a
	 * run, including `reauthorise`, which signs the user out and back in and
	 * would otherwise return them to a dialog that had forgotten what they were
	 * buying.
	 *
	 * See `./funding-purpose.ts` for why the dialog is told rather than deciding.
	 */
	purpose: FundingPurpose;
	/**
	 * What the user is agreeing to, when this payment also authorises the
	 * browser and a wallet is going to ask them to sign for it.
	 *
	 * Built from the app's grant, NOT from the purpose, and the difference
	 * matters: whether a signature is coming is discovered by reading the chain,
	 * so any caller's run can reach the consent step. A user who pressed "Top
	 * up" with an unregistered signer gets their own purpose and this list.
	 */
	consent: readonly string[];
	/** The modal is showing: every phase except the closed one. */
	open: boolean;
	/** A step is in flight, so the controls are disabled. */
	busy: boolean;
	/** The ways to pay, with an availability answer for each. */
	methods: readonly PaymentMethod[];
	/** The one the user picked. */
	method: PaymentMethodId | undefined;
	/**
	 * Whether this payment also authorises the signer.
	 *
	 * Drives the wording (the user is agreeing to more than a transfer) and the
	 * gas reserve (a contract call, not a plain transfer).
	 */
	registering: boolean;
	/** How the authorisation will be proven, once the payer is known. */
	route: RegistrationRoute['kind'] | undefined;
	payer: `0x${string}` | undefined;
	/** What confirming will send. */
	value: bigint;
	/** `value` in native currency, for display. */
	valueText: string;
	/** What `value` buys, when the chain prices actions. */
	creditsText: string | undefined;
	/**
	 * A faucet claim has completed for this payer.
	 *
	 * Kept so the empty step can offer "Continue" after a claim instead of only
	 * "get funds": the claim returns once its transaction is in, so the next read
	 * should see the money, and if it does not the user can retry the READ rather
	 * than claiming twice.
	 */
	claimed: boolean;
	/**
	 * What a faucet claim dispensed, when one succeeded.
	 *
	 * Kept so every later read can floor the payer's balance at it. The wallet's
	 * own answer is allowed to be behind; this is not.
	 */
	dispensed: bigint | undefined;
	/**
	 * The amount on offer is ahead of what the chain read reported, because we
	 * watched the money arrive.
	 *
	 * The transaction is fine to send - nonce ordering takes care of that - but
	 * the WALLET may still be showing the old balance and refuse to sign until it
	 * catches up. Saying so beats a user staring at a wallet that claims they
	 * have nothing, with the app insisting they do.
	 */
	fundsPending: boolean;
	/**
	 * Why nothing can be done, on the `unavailable` phase, and what has to be
	 * renewed and why, on the `re-authorise` one.
	 */
	explanation: string | undefined;
	/**
	 * Whether the wallet that will sign does so without showing anything.
	 *
	 * Wording only: the development burner signs silently, and promising a prompt
	 * that never appears leaves the user waiting for it.
	 */
	silentSigner: boolean;
	/**
	 * The owner's credential is already in hand for this run, so nothing more
	 * will be signed. Wording only: the faucet route asks for it before the
	 * claim, so by the time it reaches `ready` there is no signature to explain.
	 */
	credentialHeld: boolean;
	/**
	 * A signature is still to come before this run can finish: a registration
	 * on the live-signature route, with no credential in hand yet. Decides
	 * whether the consent is shown and how the acting button is labelled.
	 */
	signatureAhead: boolean;
	/** The first method that can be used, which the chooser makes primary. */
	primaryMethod: PaymentMethodId | undefined;
	error: string | undefined;
	details: string | undefined;
};

// Only the fields a run does not carry over. `purpose` and `consent` are set
// when the flow is built and again by `start`, so they are deliberately absent:
// spreading `CLOSED` must never blank the words the dialog is currently
// rendering, and a closed dialog renders nothing anyway.
const CLOSED: Omit<TopUpState, 'purpose' | 'consent'> = {
	phase: 'idle',
	open: false,
	busy: false,
	methods: [],
	method: undefined,
	registering: false,
	route: undefined,
	payer: undefined,
	value: 0n,
	valueText: '0',
	creditsText: undefined,
	claimed: false,
	dispensed: undefined,
	fundsPending: false,
	explanation: undefined,
	silentSigner: false,
	credentialHeld: false,
	signatureAhead: false,
	primaryMethod: undefined,
	error: undefined,
	details: undefined,
};

export type TopUpFlowDeps = FaucetClaimDeps &
	Pick<
		Context,
		| 'connection'
		| 'payment'
		| 'signerBalance'
		| 'credits'
		| 'deployments'
		| 'delegation'
		| 'confirmation'
		// This browser's own key, which the faucet funds when the account
		// cannot send: it then pays for its own registration. See `choose`.
		| 'signerExecutor'
		// What this app's key is for. Configuration, like `credits`, and for the
		// same reason: the flow needs an answer on every run, whoever opened it,
		// so it cannot be an argument to one call site. See ui/delegation/grant.
		| 'signerGrant'
	>;

export type TopUpFlowConfig = {
	faucetApi?: string;
	faucetLink: string;
	/** Whether a faucet is configured; without one an empty payer is a dead end. */
	hasFaucet: boolean;
};

/**
 * What a registration can end as: everything a purchase can, plus the one
 * outcome only a registration has.
 *
 * `stale-credential` is deliberately NOT an error. The contract refusing the
 * owner's stored signature says the stored copy and the signed copy disagree,
 * which no amount of retrying fixes and which nothing local could have
 * detected; the remedy is a fresh credential. See ui/delegation/register-delegate.
 */
type RegistrationOutcome = GetCreditsResult | {status: 'stale-credential'};

export type TopUpFlow = Readable<TopUpState> & {
	/**
	 * The two purposes this template's own callers pay for.
	 *
	 * Ready-made because both need something the call site has no reason to
	 * hold: `topUp` needs the chain's credits configuration, and `authorise`
	 * needs the app's grant. A descendant paying for something else builds its
	 * own `FundingPurpose` and passes that; it does not extend this.
	 */
	readonly purposes: {topUp: FundingPurpose; authorise: FundingPurpose};
	/**
	 * Open the flow: work out who can pay, and offer the choice.
	 *
	 * The purpose is REQUIRED, and deliberately has no default. A default is
	 * what the old two-way branch effectively was, and it is how one caller's
	 * words ended up in front of every other caller's users.
	 */
	start(purpose: FundingPurpose): Promise<void>;
	/** Take one of the offered payment methods. */
	choose(method: PaymentMethodId): Promise<void>;
	/** Send the faucet at whoever is paying, then return to the transfer step. */
	claim(): Promise<void>;
	/** Re-read the payer's balance. */
	refresh(): Promise<void>;
	confirm(): Promise<void>;
	/**
	 * Sign in again, to be handed a fresh credential, and carry on.
	 *
	 * The remedy for every missing or spent credential, and the reason
	 * `re-authorise` is one route rather than three: a hosted account mints its
	 * credentials at sign-in, so that is where a new one comes from. Driven from
	 * a button, which is a user gesture and therefore allowed to open a popup.
	 */
	reauthorise(): Promise<void>;
	/** Back to the list of payment methods. */
	back(): void;
	/**
	 * The user asked to close the modal by clicking away from it or pressing
	 * escape, which is NOT the same as pressing Cancel. See the implementation.
	 */
	dismiss(): void;
	cancel(): Promise<void>;
};

export function createTopUpFlow(
	deps: TopUpFlowDeps,
	config: TopUpFlowConfig,
): TopUpFlow {
	const {
		connection,
		payment,
		signerBalance,
		credits,
		deployments,
		delegation,
		accountExecutor,
		signerExecutor,
		publicClient,
		balanceCheck,
		confirmation,
		signerGrant,
	} = deps;

	// Built once: neither depends on anything a run discovers.
	const purposes = {
		topUp: topUpPurpose(credits),
		authorise: authorisationPurpose(signerGrant),
	} as const;

	// The consent list is the app's answer rather than a run's, so it is fixed
	// here and simply not rendered on the runs that never reach a signature.
	const consent = consentBullets(signerGrant);

	// A closed flow still needs SOMETHING in `purpose`: the store is read before
	// the first `start`, and a component forced to guard every field against
	// undefined is a component doing the branching this change removes. Funding
	// the signer is the honest placeholder, being what this flow does when nobody
	// has said otherwise, and it is never on screen: `open` stays false until
	// `start` has replaced it.
	const initial: TopUpState = {...CLOSED, purpose: purposes.topUp, consent};
	const store = writable<TopUpState>(initial);
	let state: TopUpState = initial;

	/**
	 * Which run of the flow is current.
	 *
	 * Closing has to work even mid-step: a modal whose only escape is disabled
	 * while a wallet is thinking is a trap. So `cancel` closes unconditionally and
	 * bumps this, and every step checks it after each await before writing state.
	 * Without that, a connect that resolves after the user gave up would reopen
	 * the modal on top of whatever they moved on to.
	 */
	let session = 0;
	const stale = (mine: number) => mine !== session;

	/**
	 * The owner's credential, once obtained, for the rest of THIS run.
	 *
	 * Held because the run can pause after it: a wallet that exposes one account
	 * at a time has to be switched back to the payer before the transaction can
	 * be sent, and re-entering the flow must not ask the owner to sign the same
	 * authorisation again. Dropped with the run, since it authorises one specific
	 * signer at one specific contract.
	 *
	 * The deadline travels WITH the signature, always: it is inside the signed
	 * bytes and the contract cannot know it any other way, so a signature
	 * separated from its deadline is a signature that cannot be submitted.
	 */
	let credential: DelegationCredential | undefined;

	/** Whom the faucet last paid: a node may not have seen it yet. */
	let funded: {address: `0x${string}`; justFunded: JustFunded} | undefined;

	/**
	 * Credentials the contract has already refused, for as long as this app is
	 * loaded.
	 *
	 * The stored record belongs to the WALLET, and the connect library offers no
	 * way to delete one, so "invalidate the stored credential" can only be done
	 * here: a refused signature is remembered and never chosen again. Without it,
	 * cancelling out of the remedy and reopening the flow would pick the same
	 * doomed credential and fail the same way, forever.
	 *
	 * Outlives a run, and deliberately: a refusal is a fact about the credential,
	 * not about the attempt. It dies with the page, which is the same lifetime as
	 * the copy of the record the app is reading.
	 */
	const refusedCredentials = new Set<`0x${string}`>();

	/**
	 * The (chain, contract) pair everything about delegation here is scoped to.
	 *
	 * ONE value, from the store that READ the chain, so the credential that is
	 * picked, the message that is signed and the contract that is written to
	 * cannot disagree. The contract's address and the chain id are inside the
	 * signed bytes, which is what bounds the authority to this app - and it also
	 * means a mismatch here is not detectable locally, only by a revert.
	 */
	const delegationTarget: DelegationTarget = {
		chainId: delegation.registry.chainId,
		contract: delegation.registry.address,
	};

	const set = (patch: Partial<TopUpState>) => {
		const was = state.phase;
		state = {...state, ...patch};
		// Derived rather than set at each of the places the credential changes, so
		// none of them can forget it.
		state.credentialHeld = credential !== undefined;
		state.signatureAhead =
			state.registering &&
			state.route === 'live-signature' &&
			!state.credentialHeld;
		state.primaryMethod = state.methods.find((m) => m.available)?.id;
		state.open = state.phase !== 'idle';
		state.busy =
			state.phase === 'preparing' ||
			state.phase === 'connecting' ||
			state.phase === 'signing-in' ||
			state.phase === 'claiming' ||
			state.phase === 'sending';

		// A question about a wallet request stops mattering the moment the wallet
		// answers. Taking it back here rather than in each caller means every way
		// out of that state does it: the signature arriving, the transaction
		// landing, an error, or the user cancelling anyway.
		if (was === 'sending' && state.phase !== 'sending') {
			confirmation.withdraw();
		}

		// The path a run took, in development only.
		//
		// This flow spans two wallets, a faucet, a signature and a transaction, and
		// when it stops somewhere unexpected the modal shows only where it ended up.
		// A line per step is what makes "it just did nothing" reportable, by anyone,
		// without attaching a debugger.
		if (import.meta.env.DEV && state.phase !== was) {
			console.log(
				`[top-up] ${was} -> ${state.phase}`,
				JSON.stringify({
					method: state.method,
					route: state.route,
					registering: state.registering,
					payer: state.payer,
					value: state.value.toString(),
					error: state.error,
				}),
			);
		}

		store.set(state);
	};

	const currency = () => deployments.get().chain.nativeCurrency;

	/** The account, its signer and what the connection can prove about them. */
	const delegationAccount = (): DelegationAccount | undefined =>
		delegationAccountOf(get(connection), delegationTarget, refusedCredentials);

	/** Whether the authenticated account can submit a transaction at all. */
	const ownerCanSend = (): boolean => get(accountExecutor).status === 'ready';

	/**
	 * The public client that reads the chain for a given payer.
	 *
	 * WHICH CONNECTION ANSWERS depends on who is paying: the app's own client
	 * knows about the signed-in account, the payment rail's about a wallet the
	 * user just connected. Handing the wrong one over reads the right address on
	 * the wrong chain. This is the part `core/funding` cannot decide, which is
	 * why it takes a reader rather than finding one.
	 *
	 * Returned as the full client, because `submitRegistration` also waits on a
	 * receipt with it. Only the balance-reading subset is narrowed, at the one
	 * call that needs it.
	 */
	const readerFor = (method: PaymentMethodId | undefined) =>
		method === 'wallet' ? payment.publicClient : publicClient;

	/**
	 * What this payer could send right now, after the gas of sending it.
	 *
	 * The two chain reads, the EIP-1559 fee estimate, the gas reserve and the
	 * rule for a wallet that has not seen a faucet claim yet all live in
	 * `core/funding` (see `readSendable` and `reconcileBalance` there, which is
	 * where each of those failures is explained).
	 *
	 * What stays HERE is the only part that is about a top-up: how much gas the
	 * terminal transaction costs. A registration is a contract call, an ordinary
	 * top-up is a plain transfer (often the signer's first, which creates its
	 * account), and reserving the transfer's gas for a
	 * registration would size a top-up the payer cannot afford to send.
	 */
	const readSendable = (
		address: `0x${string}`,
		method: PaymentMethodId | undefined,
		registering: boolean,
		/** What a faucet just dispensed. See `reconcileBalance`. */
		knownToHold?: bigint,
	): Promise<Sendable> =>
		readSendableFrom(readerFor(method) as unknown as BalanceReader, {
			address,
			ceiling: topUpCeiling(credits),
			gas: registering ? REGISTRATION_GAS : TOP_UP_GAS,
			knownToHold,
		});

	/**
	 * The account the WALLET switched to, which the connection has not adopted.
	 *
	 * On an account change @etherplay/connect does NOT update `account`. It
	 * records the new address as `wallet.accountChanged` and waits for the app,
	 * because for the app's own connection an account change is an identity
	 * change and must never be followed silently.
	 *
	 * It auto-adopts only when `useCurrentAccount` is set, and that same setting
	 * suppresses the account PICKER at connect time. A payer wants both: a list
	 * when the wallet offers several accounts, and following the switch when the
	 * wallet offers one at a time, as Rabby does. So the setting stays off and
	 * the change is adopted here, explicitly.
	 */
	const accountChangedOf = ($payment: unknown): `0x${string}` | undefined =>
		($payment as {wallet?: {accountChanged?: `0x${string}`}} | undefined)
			?.wallet?.accountChanged;

	/** How many wallets the PAYMENT connection can see, which is the one used. */
	const walletsAvailable = (): number => {
		const $payment = get(payment.connection) as unknown as {
			wallets?: unknown[];
		};
		return $payment?.wallets?.length ?? 0;
	};

	/**
	 * Which proof of authorisation this payer can produce.
	 *
	 * Undefined when the signer is already a delegate, because then there is
	 * nothing to prove and this is an ordinary transfer.
	 */
	const routeFor = (payer: `0x${string}` | undefined): RegistrationRoute => {
		const account = delegationAccount();
		const $delegation = get(delegation);
		return chooseRegistrationRoute({
			owner: account?.owner,
			payer,
			ownerCanSend: ownerCanSend(),
			// What the connection holds FOR THIS CONTRACT, which is the same pair the
			// chain read above was scoped to. See delegationTarget.
			credential: account?.credential ?? {kind: 'none'},
			ownerCanSignLive: !!account?.canSignLive,
			withdrawn: $delegation.step === 'Loaded' ? $delegation.withdrawn : false,
		});
	};

	/**
	 * Park the flow on a route nothing here can carry out.
	 *
	 * Two endings rather than one, because the remedy differs: `unavailable`
	 * means nothing the user does from here can work, while `re-authorise` has a
	 * next step, it just is not a payment.
	 */
	const park = (
		route: Extract<RegistrationRoute, {kind: 'unavailable' | 're-authorise'}>,
		payer?: `0x${string}`,
	) => {
		set({
			phase: route.kind === 'unavailable' ? 'unavailable' : 're-authorise',
			...(payer ? {payer} : {}),
			route: route.kind,
			explanation:
				route.kind === 'unavailable'
					? route.reason
					: reauthoriseExplanation(route.reason),
		});
	};

	/** Land on the transfer step, or on the faucet step when nothing can be sent. */
	const settle = (payer: `0x${string}`, sendable: Sendable) => {
		const {value} = sendable;
		const route = state.registering ? routeFor(payer) : undefined;

		// A payer that cannot prove the authorisation is a dead end for THIS
		// payer, and saying so beats sending a transaction that reverts.
		if (route?.kind === 'unavailable' || route?.kind === 're-authorise') {
			park(route, payer);
			return;
		}

		// THE FAUCET ROUTE SENDS NOTHING ON. The key pays only its own gas, from
		// what the faucet gave it, so there is no amount to offer: `ready` means
		// it can cover the registration, and only a registration gets there (a
		// plain top-up through the faucet is the claim itself, see `claim`).
		if (state.method === 'faucet') {
			set({
				phase: state.registering && value > 0n ? 'ready' : 'empty',
				payer,
				fundsPending: sendable.pending,
				route: route?.kind,
				silentSigner: signsWithoutPrompt(get(connection)),
				value: 0n,
				valueText: '0',
				creditsText: undefined,
			});
			return;
		}

		const {decimals} = currency();
		set({
			phase: value === 0n ? 'empty' : 'ready',
			payer,
			fundsPending: sendable.pending,
			route: route?.kind,
			// The confirm step carries the explanation of what is about to be signed,
			// so it needs to know whether a wallet will actually prompt.
			silentSigner: signsWithoutPrompt(get(connection)),
			value,
			valueText: formatAmount(value, decimals),
			creditsText: credits
				? formatCredits(toCredits(value, credits.creditUnit))
				: undefined,
		});
	};

	// The payer can change UNDERNEATH an open modal, and nothing here would
	// otherwise notice.
	//
	// Wallets like Rabby expose one account at a time, and switching account in
	// the wallet does not close this modal. Without following it, the modal went
	// on naming the OLD account and offering an amount computed from ITS balance,
	// and pressing continue then sent from an account the wallet no longer had
	// selected: the connection had already invalidated itself, so the attempt
	// silently reopened the wallet picker instead of paying.
	//
	// Everything that depends on the payer is re-derived here: who is shown, how
	// much can be sent, and which registration route is open to them.
	let reading = 0;
	payment.connection.subscribe(($payment) => {
		if (state.method !== 'wallet') return;
		if (state.phase !== 'ready' && state.phase !== 'empty') return;

		// `accountChanged` FIRST: it holds the new account, while `account` is
		// still the old one until the change is adopted.
		const changed = accountChangedOf($payment);
		const target = changed ?? payerAddressOf($payment);
		if (!target) return;
		if (sameAddress(target, state.payer)) return;

		const token = ++reading;
		const mine = session;
		void (async () => {
			try {
				// Adopt it, so the connection the transfer is sent through points at
				// the account being shown. Without this the modal would name one
				// account and pay from another.
				if (changed) await payment.connection.connectToAddress(changed);
				const sendable = await readSendable(
					target,
					'wallet',
					state.registering,
				);
				// A later change won the race; its result is the current one.
				if (token !== reading || stale(mine)) return;
				settle(target, sendable);
				// A different account has not been fauceted, whatever the last one did,
				// so what the faucet dispensed says nothing about THIS one's balance.
				set({
					claimed: false,
					dispensed: undefined,
					error: undefined,
					details: undefined,
				});
			} catch (error) {
				if (token !== reading) return;
				console.error('Could not switch to the new account', error);
				set({error: 'Could not switch to the account the wallet selected'});
			}
		})();
	});

	/**
	 * Get the wallet onto `address`, or stop.
	 *
	 * The wallet decides who it will act as, and the app's connection is only its
	 * record of who it last agreed to. A wallet exposing one account at a time
	 * (Rabby) leaves those two disagreeing the moment the user switches, and then
	 * a signature comes back from the wrong key or a transaction is refused, both
	 * as an opaque wallet error.
	 *
	 * ASKS THE CONNECTION RATHER THAN INSPECTING IT, which is the change 0.12.0
	 * made possible and the reason the `switch-account` step is gone. This used to
	 * read the wallet's accounts itself, decide the answer was no, and park the
	 * flow on a step whose only content was an instruction and a Retry button that
	 * re-ran the same check. Naming the address in `ensureConnected` hands the
	 * whole exchange to the library: it parks on `connection.addressUnavailable`,
	 * ConnectionFlow renders that as an instruction, and when the user switches
	 * account the ORIGINAL request carries on by itself. There is no retry to
	 * wire, because there is nothing to re-run.
	 *
	 * `remember` is the caller's, and the two callers want opposite things: the
	 * app connection persists the wallet it last used, the payment rail clears
	 * that slot before every payment so the payer is chosen afresh.
	 *
	 * Returns whether to carry on; when it stops, it has already said why.
	 */
	const ensureWalletIsOn = async (
		target: SignableConnection,
		address: `0x${string}`,
		options: {remember: boolean},
	): Promise<boolean> => {
		try {
			await ensureCanSignAs(target, {address}, options);
			return true;
		} catch (error) {
			const refusal = connectionRefusal(error);
			// ONLY A DECISION IS SILENT. Dismissing the instruction settles as
			// `address-unavailable-acknowledged`, which is the user saying no and
			// needs no words; `unreachable` and `superseded` are real answers, and
			// reporting them as a quiet return to `ready` would leave the user
			// pressing a button that appears to do nothing.
			if (isUserRejectionError(error) || (refusal && isUserDecision(refusal))) {
				set({phase: 'ready', error: undefined, details: undefined});
				return false;
			}
			if (refusal) {
				set({phase: 'ready', error: refusalExplanation(refusal)});
				return false;
			}
			console.error('Could not reach the account that has to act', error);
			set({
				phase: 'ready',
				error: 'Could not reach the account this needs. Try again.',
				details: errorDetails(error),
			});
			return false;
		}
	};

	/**
	 * Get the owner's authorisation, normalising the outcome.
	 *
	 * ONE CALL for both kinds of owner: a hosted account hands back what it
	 * minted at sign-in, a wallet owner is asked to sign now. Which of the two is
	 * about to happen was already decided by the route, and only so the app can
	 * say the right thing beforehand (a consent step and a "Sign and pay" button
	 * for the one that opens a wallet, nothing for the one that does not).
	 *
	 * Called HERE and not while choosing the route, because on the wallet path it
	 * opens a wallet: asking during route selection would prompt the user merely
	 * to work out what to put on screen.
	 */
	const obtainCredential = async (
		account: DelegationAccount,
		mine: number,
	): Promise<
		| {status: 'signed'; credential: DelegationCredential}
		| {status: 'cancelled'}
		| {status: 'error'; message: string; details: string}
	> => {
		try {
			const signed = await fetchDelegation({
				connection,
				target: delegationTarget,
				delegate: account.delegate,
			});
			if (stale(mine)) return {status: 'cancelled'};
			return {status: 'signed', credential: signed};
		} catch (error) {
			if (isUserRejectionError(error)) return {status: 'cancelled'};
			console.error('Could not obtain the delegation credential', error);
			return {
				status: 'error',
				// Only ever shown on the live path; the hosted one has a remedy
				// rather than a message. See the caller.
				message: 'The authorisation was not signed, so nothing was sent.',
				details: errorDetails(error),
			};
		}
	};

	/**
	 * End the current run.
	 *
	 * Unconditional, including mid-step: see `session`. Deliberate, because the
	 * only things that reach it are the Cancel button and a dismissal that has
	 * already been checked (see `dismiss`). A named function rather than a method,
	 * so it does not depend on how it was called.
	 */
	const cancelRun = () => {
		session++;
		credential = undefined;
		set({...CLOSED});
	};

	/**
	 * Faucet the account the modal is NAMING.
	 *
	 * `state.payer` and nothing else. It is the address shown, the address the
	 * amount was priced from, and the address the transaction will be sent by, so
	 * asking anything else who is paying can only introduce a disagreement -
	 * which is exactly what happened: the faucet funded an account the user was
	 * not looking at, while the screen went on showing an empty one.
	 */
	const claimForPayer = (payer: `0x${string}`) =>
		fundAddress(
			deps,
			{faucetApi: config.faucetApi, faucetLink: config.faucetLink},
			payer,
		);

	/** Whether the signer still has to be authorised, read fresh from the chain. */
	const resolveRegistering = async (): Promise<boolean> => {
		const account = delegationAccount();
		if (!account) return false;
		// Read now rather than trusting the poll: this decides which methods can
		// work and how much gas to keep back, and a stale "already registered"
		// would size the top-up for a transfer and then send a contract call.
		const $delegation = await delegation.update();
		return !isRegistered($delegation);
	};

	/** Perform the payment (and the registration, when there is one). */
	const perform = async (): Promise<void> => {
		const mine = session;
		const signer = signerAccountOf(get(connection));
		const account = delegationAccount();
		if (!signer || !account) {
			// A phase as well as the message: this can be reached from 'sending', and
			// leaving it there would spin forever on a run that has already stopped.
			// Every early return below owes the user the same.
			set({
				phase: state.value > 0n ? 'ready' : 'failed',
				error: 'Signed out, so there is nothing to top up',
			});
			return;
		}

		// The amount was computed from a specific account's balance, so it is only
		// valid for that account. If the wallet switched between the last read and
		// this click (the watcher above is asynchronous, this is not), re-read
		// instead of sending a figure sized for somebody else.
		if (state.method === 'wallet') {
			const current = payerAddressOf(get(payment.connection));
			if (current && state.payer && !sameAddress(current, state.payer)) {
				const sendable = await readSendable(
					current,
					'wallet',
					state.registering,
				);
				if (stale(mine)) return;
				settle(current, sendable);
				set({
					claimed: false,
					dispensed: undefined,
					error: 'The wallet switched account. Check the amount and continue.',
				});
				return;
			}
		}

		// Resolved HERE, once, rather than trusting what the last read settled on:
		// the payer decides the route, and the payer can change under an open modal.
		// Two places deciding this is how a signature gets requested without the
		// explanation the user was promised.
		const route = state.registering ? routeFor(state.payer) : undefined;

		if (route?.kind === 'unavailable' || route?.kind === 're-authorise') {
			park(route);
			return;
		}

		// THE OWNER'S CREDENTIAL, asked for while the wallet is actually on the
		// owner's account. Held for the run, so a wallet that has to be switched
		// back and forth is never asked to sign the same thing twice.
		//
		// Both signature routes come through the same call, and the wallet check is
		// the visible difference between them. It is skipped for the pre-signed
		// route because there is no wallet in that story at all: the account's key
		// lives at a host, and asking a payer's wallet to switch to an account it
		// does not hold would be an instruction nobody can follow.
		const asksLive = route?.kind === 'live-signature';
		const needsCredential = asksLive || route?.kind === 'pre-signed';

		if (needsCredential && !credential) {
			// `remember: true`: this is the user's own wallet on the app connection,
			// which auto-connects to whichever it saw last. Getting it onto the owner
			// account to sign must not cost them that memory.
			// Not on the faucet route: an owner that cannot send has no wallet on
			// the connection to switch, and the signature comes from its host.
			if (
				asksLive &&
				state.method !== 'faucet' &&
				!(await ensureWalletIsOn(connection, account.owner, {remember: true}))
			) {
				return;
			}

			set({phase: 'sending', error: undefined, details: undefined});
			const signed = await obtainCredential(account, mine);
			if (stale(mine)) return;
			if (signed.status === 'cancelled') {
				set({phase: 'ready'});
				return;
			}
			if (signed.status !== 'signed') {
				// A wallet that failed to sign is a failure to report and try again.
				// A HOSTED account that cannot produce its credential is not: it
				// cannot sign after sign-in at all, so there is nothing to retry and
				// the remedy is the one the library names in its own error, which is
				// to sign in again. Reporting that as "the authorisation was not
				// signed" would be both untrue and a dead end.
				if (asksLive) {
					set({
						phase: 'ready',
						error: signed.message,
						details: signed.details,
					});
				} else {
					park({kind: 're-authorise', reason: 'expired'});
				}
				return;
			}
			credential = signed.credential;
		}

		// AND ONLY THEN the payer, which for a one-account-at-a-time wallet is the
		// account the user has just been asked to switch AWAY from. Checking it
		// after the signature rather than before is what makes that one switch each
		// way instead of a dance the user has to work out for themselves.
		if (state.method === 'wallet' && state.payer) {
			// `remember: false`, the opposite of the signing call above: the rail
			// disconnects after every payment so the user re-picks a payer, and
			// persisting one here would put it straight back into the slot that
			// clearing exists to empty.
			if (
				!(await ensureWalletIsOn(payment.connection, state.payer, {
					remember: false,
				}))
			) {
				return;
			}
		}

		set({phase: 'sending', error: undefined, details: undefined});

		const result: RegistrationOutcome = route
			? await registerAndFund(account, credential, mine)
			: await fundOnly(signer.address);

		if (stale(mine)) return;

		if (result.status === 'bought') {
			// Names WHO was funded, and lets the balance check decide whether that is
			// the account it is blocked on. A no-op unless something actually is (see
			// balance-check-store), so this is safe from the panel too.
			//
			// It used to pass the signer's balance from before the send instead, which
			// quietly asserted that anything blocked was blocked on the SIGNER. With a
			// payment rail that is not given: the blocked transaction may be one the
			// payer was sending, and telling the check about a signer top-up would have
			// it watch the wrong balance. Saying which account moved lets it answer
			// that itself, from the store it is actually watching.
			balanceCheck.markFundingRequested(signer.address);
			void signerBalance.update();
			set({...CLOSED});
		} else if (result.status === 'insufficient') {
			// Pre-computed from the payer's balance, so reaching here means it moved
			// under us. Re-read rather than re-offering a stale figure.
			const payer = state.payer;
			if (payer) {
				const sendable = await readSendable(
					payer,
					state.method,
					state.registering,
					state.dispensed,
				);
				if (stale(mine)) return;
				settle(payer, sendable);
			}
			set({error: 'The paying account can no longer cover that amount'});
		} else if (result.status === 'stale-credential') {
			// NOT a contract error, however it arrived. Every field stored beside the
			// signature is a copy of what is inside it, so a disagreement cannot be
			// noticed until the contract refuses to recover the owner's address - and
			// at that point the only thing to do is throw the credential away and get
			// a fresh one, which is what makes the mismatch self-healing.
			//
			// Thrown away in BOTH senses: dropped from this run, and remembered as
			// refused so that no later run picks the same one out of the wallet's
			// records again.
			if (credential) refusedCredentials.add(credential.signature);
			credential = undefined;
			park({kind: 're-authorise', reason: 'expired'});
		} else if (result.status === 'cancelled') {
			set({phase: 'ready'});
		} else {
			set({phase: 'ready', error: result.message, details: result.details});
		}
	};

	/** An ordinary top-up: the signer is already a delegate, so this is a transfer. */
	const fundOnly = async (to: `0x${string}`): Promise<GetCreditsResult> => {
		if (state.method === 'account') {
			return fundSignerFromAccount(deps, {to, value: state.value});
		}
		if (state.method === 'faucet') {
			// The faucet's claim already WAS the top-up (see `claim`); there is no
			// transfer to make, and treating it as a wallet would open one.
			return {
				status: 'error',
				message: 'Nothing to send: the faucet funds this browser directly.',
				details: 'fundOnly reached on the faucet route',
			};
		}
		return getCredits({payment, signerBalance}, {to, value: state.value});
	};

	/**
	 * Register the signer and fund it in ONE transaction.
	 *
	 * Which entry point, and who sends it, both fall out of the route:
	 * - `direct`: the owner sends `registerDelegate` itself, so no signature
	 *   exists and none is needed. Reached both by paying from the account and by
	 *   pointing the payment rail at the account the user signed in as.
	 * - `pre-signed`: the connection already carries the owner's signature, so
	 *   there is nothing to prompt.
	 * - `live-signature`: the owner's wallet is asked for it now, after the
	 *   consent step has explained what is being signed.
	 */
	const registerAndFund = async (
		account: DelegationAccount,
		credential: DelegationCredential | undefined,
		mine: number,
	): Promise<RegistrationOutcome> => {
		if (stale(mine)) return {status: 'cancelled'};

		const request = registrationRequest({
			owner: account.owner,
			delegate: account.delegate,
			value: state.value,
			// The deadline that was SIGNED, carried through untouched. It is inside
			// the signed bytes, so a value made up here (or a zero standing in for a
			// forgotten one) makes the contract recover a different address, with
			// nothing about the failure saying which field was wrong.
			credential,
		});

		// The contract the delegation state was READ from, rather than a second
		// lookup: registering anywhere else would spend the user's money and leave
		// the send this was unblocking still blocked. See onchain/delegation.
		const {registry} = delegation;

		// The direct route is the owner sending, which for the account method is
		// the app's own account executor and for the payment method is the payment
		// rail pointed at that same account. Everything else is submitted by the
		// payer, whoever they are.
		const viaAccount = state.method === 'account';
		const $executor = get(accountExecutor);
		if (viaAccount && $executor.status !== 'ready') {
			return {
				status: 'error',
				message: 'This account cannot send a transaction.',
				details: `account executor status: ${$executor.status}`,
			};
		}

		// The faucet route: this browser's key submits the owner's credential
		// itself, paying its own gas from what the faucet sent it.
		const $signerExecutor = get(signerExecutor);
		const viaSigner = state.method === 'faucet';
		if (viaSigner && $signerExecutor.status !== 'ready') {
			return {
				status: 'error',
				message: 'This browser has no key to send with.',
				details: `signer executor status: ${$signerExecutor.status}`,
			};
		}

		const client =
			viaSigner && $signerExecutor.status === 'ready'
				? $signerExecutor.client
				: viaAccount && $executor.status === 'ready'
					? $executor.client
					: payment.walletClient;

		const result = await submitRegistration({
			registry: {address: registry.address, abi: registry.abi},
			client,
			publicClient: readerFor(state.method),
			account:
				viaSigner && $signerExecutor.status === 'ready'
					? $signerExecutor.account
					: viaAccount && $executor.status === 'ready'
						? $executor.account
						: (state.payer as `0x${string}`),
			request,
			justFunded:
				viaSigner &&
				$signerExecutor.status === 'ready' &&
				sameAddress(funded?.address, $signerExecutor.address)
					? funded?.justFunded
					: undefined,
			// cancelled, or another account, while a node had not seen the funds
			wanted: () => {
				const $now = get(signerExecutor);
				return (
					!stale(mine) &&
					$now.status === 'ready' &&
					sameAddress($now.address, account.delegate)
				);
			},
		});

		if (result.status === 'registered') {
			// The rest of the app gates on this read, so refresh it before the modal
			// closes: a Send offered against a stale "not registered" would send the
			// user straight back here.
			await delegation.update();
			return {status: 'bought'};
		}
		return result;
	};

	// Named, rather than returned inline, so one step can drive another (see
	// `reauthorise`) without depending on how it was called: `this` in an object
	// literal is whatever the caller bound, and these are routinely passed around
	// as bare functions in event handlers.
	const flow: TopUpFlow = {
		subscribe: store.subscribe,
		purposes,

		async start(purpose: FundingPurpose) {
			if (state.busy) return;
			const mine = ++session;
			credential = undefined;
			// The purpose is adopted BEFORE anything is on screen, so the first
			// frame of the dialog already carries the caller's words rather than
			// the previous run's.
			set({...CLOSED, purpose, phase: 'preparing'});
			try {
				const registering = await resolveRegistering();
				if (stale(mine)) return;
				set({registering});

				const canSend = ownerCanSend();
				const owner = delegationAccount()?.owner;
				// Only ask the chain what the account holds when it could actually
				// send: without a wallet the figure decides nothing.
				const accountSpendable =
					canSend && owner
						? (await readSendable(owner, 'account', registering)).value
						: 0n;
				if (stale(mine)) return;

				const $delegation = get(delegation);
				// Withdrawal is per delegate and only an owner-sent registration
				// clears it, so EVERY route that is not the owner sending is closed
				// by it: another wallet, and this browser's own key alike.
				const withdrawnHere =
					registering && $delegation.step === 'Loaded' && $delegation.withdrawn;
				const methods = paymentMethods({
					accountSpendable,
					ownerCanSend: canSend,
					walletsAvailable: walletsAvailable(),
					// An empty account is still a way to pay when the faucet can fund
					// it: choosing it lands on the 'empty' step, whose claim funds the
					// account and comes back to the payment.
					faucetCanFund: config.hasFaucet,
					// WHY a third-party wallet cannot work here is a fact about the
					// registration, not about paying, so the wording travels with it
					// rather than living in `core/funding`. Withdrawal is per delegate:
					// only an owner-sent `registerDelegate` clears it, so re-authorising
					// the SAME signer cannot go through another wallet.
					walletRouteBlocked: withdrawnHere
						? {
								reason:
									"You withdrew this browser's access before, and only your own account can authorise it again.",
							}
						: undefined,
					// An account that cannot send, on a chain with a faucet: the faucet
					// funds THIS BROWSER'S key, which then pays for itself. Found on a
					// phone signed in by email, which was told there was no way to pay
					// while the faucet was right there.
					signerFundable: get(signerExecutor).status === 'ready',
					signerRouteBlocked: withdrawnHere
						? {
								reason:
									"You withdrew this browser's access before, and only your own account can authorise it again.",
							}
						: undefined,
				});

				const available = availablePaymentMethods(methods);
				if (available.length === 0) {
					// A real, reachable state rather than a bug: a hosted account in a
					// browser with no wallet can neither send nor find a wallet to pay
					// with. Explained, not hidden behind a disabled button.
					set({
						phase: 'unavailable',
						methods,
						explanation: NO_PAYMENT_METHOD_EXPLANATION,
					});
					return;
				}

				// ALWAYS SHOWN, even when only one method can be used.
				//
				// It reads like a step that decides nothing, and skipping it was a
				// mistake: this screen is the only place that says WHY money is being
				// asked for at all - that this browser holds a key which has to be
				// authorised and funded, or that the in-app balance is what pays for
				// moves. Going straight to "Cost: 0.01 ETH, [Continue]" is an amount
				// with no reason attached. The unavailable methods carry their reasons
				// with them, which is the other half of the same explanation.
				set({phase: 'choosing', methods});
			} catch (error) {
				if (stale(mine)) return;
				console.error('Could not work out how to pay', error);
				set({
					phase: 'failed',
					error: 'Could not work out how to pay',
					details: errorDetails(error),
				});
			}
		},

		async choose(method: PaymentMethodId) {
			if (state.busy) return;
			const mine = session;
			const offered = state.methods.find((m) => m.id === method);
			if (offered && !offered.available) return;
			set({method, error: undefined, details: undefined, claimed: false});

			if (method === 'account') {
				// Nothing to connect: the account is already signed in, which is the
				// point of offering this first. One transaction, one wallet prompt.
				set({phase: 'preparing'});
				try {
					const owner = delegationAccount()?.owner;
					if (!owner) {
						set({
							phase: 'failed',
							error: 'Signed out, so there is nothing to pay with',
						});
						return;
					}
					const value = await readSendable(owner, 'account', state.registering);
					if (stale(mine)) return;
					settle(owner, value);
				} catch (error) {
					if (stale(mine)) return;
					console.error('Could not read your account', error);
					set({
						phase: 'failed',
						error: 'Could not read your account',
						details: errorDetails(error),
					});
				}
				return;
			}

			if (method === 'faucet') {
				// The payer is this browser's own key. Nothing to connect, and the
				// route is settled HERE, before any claim: a credential that is
				// missing or spent parks on re-authorise without costing the user a
				// faucet claim they may only get once a day.
				set({phase: 'preparing'});
				try {
					const signer = signerAccountOf(get(connection));
					if (!signer) {
						set({
							phase: 'failed',
							error: 'Signed out, so there is nothing to pay with',
						});
						return;
					}
					// The key may hold enough already, from a claim whose registration
					// did not go through: then it registers without asking again.
					const sendable = await readSendable(
						signer.address,
						'faucet',
						state.registering,
					);
					if (stale(mine)) return;
					settle(signer.address, sendable);
				} catch (error) {
					if (stale(mine)) return;
					console.error('Could not read this browser’s key', error);
					set({
						phase: 'failed',
						error: 'Could not read this browser’s key',
						details: errorDetails(error),
					});
				}
				return;
			}

			set({phase: 'connecting'});
			try {
				// ALWAYS ask which account pays, every time.
				//
				// The payment connection persists the wallet it last used (and the
				// account), so a second top-up silently reused the first one's choice.
				// That is wrong here in a way it is not for signing in: the payer is
				// not the player's identity, it is whoever is paying THIS time, and it
				// is routinely a different account from the last one. Disconnecting
				// first clears both stored values, so the picker always appears.
				await payment.connection.disconnect();

				// Which account pays is chosen in the wallet, so the payer's address
				// and balance are unknown until this resolves.
				const $payment = await payment.connection.ensureConnected();
				const payer = $payment.account.address;
				const value = await readSendable(payer, 'wallet', state.registering);
				if (stale(mine)) return;
				settle(payer, value);
			} catch (error) {
				if (stale(mine)) return;
				// Rejecting the wallet prompt is an answer, not a fault: close quietly.
				if (isUserRejectionError(error)) {
					set({...CLOSED});
					return;
				}
				// 'failed', not 'idle': idle closes the modal, and the modal is the only
				// place this error can be read. Closing on failure would report the
				// problem to nobody and leave the button looking inert.
				console.error('Could not connect a paying account', error);
				set({
					phase: 'failed',
					error: 'Could not connect a paying account',
					details: errorDetails(error),
				});
			}
		},

		async claim() {
			if (state.busy || !state.payer) return;
			const mine = session;
			if (!config.hasFaucet) {
				set({
					error:
						'No faucet is configured, so this account has to be funded elsewhere',
				});
				return;
			}
			// THE CREDENTIAL FIRST, on the faucet route: a hosted account hands over
			// the one it minted at sign-in, and one it cannot produce is a
			// re-authorise, which must not cost a claim. Kept for the run, so the
			// registration that follows does not ask again.
			if (state.method === 'faucet' && state.registering && !credential) {
				const account = delegationAccount();
				const route = routeFor(state.payer);
				if (!account) {
					set({error: 'Signed out, so there is nothing to top up'});
					return;
				}
				if (route.kind === 'unavailable' || route.kind === 're-authorise') {
					park(route);
					return;
				}
				if (route.kind === 'live-signature' || route.kind === 'pre-signed') {
					set({phase: 'claiming', error: undefined, details: undefined});
					const signed = await obtainCredential(account, mine);
					if (stale(mine)) return;
					if (signed.status === 'cancelled') {
						set({phase: 'empty'});
						return;
					}
					if (signed.status !== 'signed') {
						if (route.kind === 'live-signature') {
							set({
								phase: 'empty',
								error: signed.message,
								details: signed.details,
							});
						} else {
							park({kind: 're-authorise', reason: 'expired'});
						}
						return;
					}
					credential = signed.credential;
				}
			}

			set({phase: 'claiming', error: undefined, details: undefined});
			try {
				// The faucet returns once its transaction is IN, not merely accepted,
				// so there is nothing to wait for afterwards and no balance to poll
				// for. One read is enough, and if it somehow disagrees the user gets a
				// Continue that reads again, rather than this spinning for 30s.
				const payer = state.payer;
				const claim = await claimForPayer(payer);
				if (stale(mine)) return;

				// WHAT THE FAUCET SAID, rather than what we hoped. A faucet refuses for
				// ordinary reasons (one claim per address and per IP per day, a
				// recipient already holding enough), and the popup can simply be
				// closed. Ignoring that told the user the claim had completed and then
				// blamed the balance for being empty - which sent them round a loop of
				// re-reading a figure that was never going to change, with the one
				// message that would have explained it thrown away.
				if (claim.status === 'cancelled') {
					// Closing the faucet is an answer, not a fault. Back to the step,
					// with the claim still on offer.
					set({phase: 'empty'});
					return;
				}
				if (claim.status === 'error') {
					// `claimed` stays false, so the offer is still "get funds" rather
					// than a Continue that re-reads an untouched balance.
					set({
						phase: 'empty',
						error: `The faucet did not fund this account: ${claim.message}`,
						details: claim.details,
					});
					return;
				}

				funded = {
					address: payer,
					justFunded: justFundedOn(deployments.get().chain),
				};

				// Priced against what the faucet SENT, not against what the wallet says
				// the payer holds. The wallet is routinely a block behind here, and
				// believing it told a user who had just been funded that their account
				// was still empty, with a Continue that could only re-read the same
				// stale figure.
				// A plain top-up through the faucet is DONE: the faucet's money went
				// straight to the key the top-up is for, so there is nothing to send.
				if (state.method === 'faucet' && !state.registering) {
					balanceCheck.markFundingRequested(payer);
					void signerBalance.update();
					set({...CLOSED});
					return;
				}

				const sendable = await readSendable(
					payer,
					state.method,
					state.registering,
					claim.dispensed,
				);
				if (stale(mine)) return;
				settle(payer, sendable);
				set({claimed: true, dispensed: claim.dispensed});
				if (sendable.value === 0n) {
					set({
						error:
							state.method === 'faucet'
								? 'The faucet sent too little to cover the gas of authorising this browser.'
								: 'The faucet reported success but this account still has nothing to send. Continue to look again.',
					});
				}
			} catch (error) {
				if (stale(mine)) return;
				// Back to the faucet step, not to the transfer step: nothing arrived,
				// so there is still nothing to send.
				console.error('Could not fund the paying account', error);
				set({
					phase: 'empty',
					error: 'Could not fund the paying account',
					details: errorDetails(error),
				});
			}
		},

		/** Read the payer again, for when the money arrived after the last look. */
		async refresh() {
			if (state.busy || !state.payer) return;
			const mine = session;
			const payer = state.payer;
			set({error: undefined, details: undefined});
			try {
				// Still carrying what a claim dispensed, so a wallet that is behind
				// cannot walk this back to "empty" on a second look either.
				const sendable = await readSendable(
					payer,
					state.method,
					state.registering,
					state.dispensed,
				);
				if (stale(mine)) return;
				settle(payer, sendable);
				if (sendable.value === 0n) {
					set({
						claimed: true,
						error: 'Still nothing to send from this account',
					});
				}
			} catch (error) {
				console.error('Could not read the paying account', error);
				set({error: 'Could not read the paying account'});
			}
		},

		async confirm() {
			// The faucet route sends no value: the key pays only its own gas.
			if (state.busy) return;
			if (state.method === 'faucet') {
				// Only a registration sends anything on this route, from `ready`.
				if (state.phase !== 'ready' || !state.registering) return;
			} else if (state.value === 0n) return;
			await perform();
		},

		/**
		 * Sign in again, then pick the flow up where it stopped.
		 *
		 * Signing OUT first, because a connection that is already signed in has
		 * nothing to mint: the credentials are handed over as part of the sign-in
		 * result. The whole account is replaced by that round trip, so nothing from
		 * before it is reused - the payer's figures are read again and the route is
		 * chosen again, which is also what lands the user back here (with the same
		 * sentence) if the new sign-in still produces nothing.
		 */
		async reauthorise() {
			if (state.phase !== 're-authorise' || state.busy) return;
			const mine = session;
			// On the faucet route the payer is this browser's key, which a sign-in
			// as another account replaces: start over rather than fund the old one.
			const payer = state.method === 'faucet' ? undefined : state.payer;
			credential = undefined;
			set({phase: 'signing-in', error: undefined, details: undefined});
			try {
				// SIGNING OUT IS PART OF THE REMEDY, not an implementation detail: a
				// connection that is already signed in has nothing to mint, since the
				// credentials are handed over as part of the sign-in result. It is
				// also the one thing about this button that can leave the user worse
				// off than before pressing it, which is why the step says so before
				// they press it and why the branches below say so afterwards.
				connection.disconnect();
				await connection.ensureConnected();
				if (stale(mine)) return;

				// Back to the payment methods when there is no payer to return to: the
				// account itself has changed, so who can pay is worth asking again.
				//
				// CARRYING THE PURPOSE THROUGH, because this is still the same errand:
				// the user asked to buy something, was sent to sign in again, and must
				// come back to a dialog that still says what they were buying.
				if (!payer) {
					// Out of `signing-in` first: it is a busy phase, and `start` ignores a
					// call made while busy, which left this run spinning forever. `start`
					// moves on to `preparing` synchronously, so this is never drawn.
					set({phase: 'choosing', methods: []});
					await flow.start(state.purpose);
					return;
				}

				// RE-READ, do not reuse: the sign-in may have landed on a different
				// account, and this decides both which routes exist and how much gas
				// to keep back. Carrying the old answer over would size a top-up for a
				// registration the new account may not need.
				const registering = await resolveRegistering();
				if (stale(mine)) return;
				set({registering});

				const sendable = await readSendable(
					payer,
					state.method,
					registering,
					state.dispensed,
				);
				if (stale(mine)) return;
				settle(payer, sendable);
			} catch (error) {
				if (stale(mine)) return;
				// Backing out of a sign-in is an answer, not a fault - but the session
				// is gone either way, so the user is told rather than left to discover
				// it from a screen that still names their account.
				//
				// THIS STEP HAS TO SPEAK FOR ITSELF, unlike the call sites that merely
				// await a connection and can leave the reporting to the connection's own
				// modal: `disconnect` is part of the remedy, so however this ends the
				// user is signed out, with this flow still open in front of them.
				const refusal = connectionRefusal(error);
				if (
					isUserRejectionError(error) ||
					(refusal && isUserDecision(refusal))
				) {
					// Now reached by a CLOSED POPUP too, which it was not before 0.6.0:
					// `ConnectionFailure('Connection cancelled')` carries no 4001 and does
					// not say "user cancelled", so backing out of a hosted sign-in used to
					// fall through and be reported as a failure with a stack trace.
					set({
						phase: 're-authorise',
						error: 'You are signed out. Sign in again to carry on.',
					});
					return;
				}
				if (refusal?.kind === 'cross-origin-blocked') {
					// `unavailable`, not `re-authorise`: the consent that would allow this
					// lives in the wallet host, so signing in again cannot reach it and
					// the step's "Sign in again" button would be an invitation to press a
					// button that can only fail. `unavailable` already means "nothing the
					// user does from here can work" and offers Close alone.
					set({
						phase: 'unavailable',
						route: undefined,
						explanation: refusalExplanation(refusal),
					});
					return;
				}
				if (refusal?.kind === 'host-refused') {
					// Stays on `re-authorise`, which keeps the button that is already
					// there. Nothing is added: the remedy for a declined permission is the
					// person answering differently, and this button is how they say so by
					// hand. Nothing here retries on their behalf.
					set({
						phase: 're-authorise',
						error: refusalExplanation(refusal),
					});
					return;
				}
				console.error('Could not sign in again', error);
				set({
					phase: 're-authorise',
					error: 'Could not sign in again, and you are now signed out.',
					details: errorDetails(error),
				});
			}
		},

		back() {
			if (state.busy) return;
			if (state.methods.length === 0) return;
			// A different payer may not need a signature at all (it may be the owner),
			// so nothing about the last one carries over.
			credential = undefined;
			set({
				phase: 'choosing',
				method: undefined,
				payer: undefined,
				route: undefined,
				value: 0n,
				valueText: '0',
				creditsText: undefined,
				claimed: false,
				dispensed: undefined,
				fundsPending: false,
				explanation: undefined,
				error: undefined,
				details: undefined,
			});
		},

		/**
		 * Dismissing by clicking away, or with escape.
		 *
		 * REFUSED WHILE A WALLET IS THINKING, and this is the one place where
		 * clicking away must not do what Cancel does. A wallet opens in its own
		 * window and takes the focus; the first click back on the page lands
		 * outside this dialog, which the dialog reads as "close me". That tore down
		 * a run that had already asked the user to sign: the signature arrived to a
		 * flow that had been abandoned, so it was dropped, no transaction was ever
		 * sent, and nothing on screen said why. An accidental click is not consent
		 * to throw away an authorisation the user just granted.
		 *
		 * They are never trapped: Cancel is offered in every phase, including the
		 * busy ones, and that button still does exactly what it says.
		 */
		dismiss() {
			if (state.busy) return;
			cancelRun();
		},

		/**
		 * Give up on this run.
		 *
		 * ASKS FIRST while the wallet is holding a request, because cancelling HERE
		 * does not cancel it THERE. The request stays in the wallet, and approving
		 * it afterwards still signs the authorisation or sends the transaction -
		 * only now the app has stopped watching, so the money moves and nothing in
		 * the UI accounts for it.
		 *
		 * It matters more than it looks. Here the worst case is a registration that
		 * lands unnoticed, which the next chain read picks up. In a game whose move
		 * is a COMMIT, an abandoned request that the user later approves is a commit
		 * on chain that the app does not know it has to reveal, and that is not
		 * recoverable. A template should get this right where it is cheap, so the
		 * game that inherits it does not have to discover the rule.
		 *
		 * Nothing else waits: with no wallet request open there is nothing to be
		 * unsure about, so Cancel closes immediately.
		 */
		async cancel() {
			if (state.phase !== 'sending') {
				cancelRun();
				return;
			}

			const stop = await confirmation.ask({
				title: 'Your wallet may still act on this',
				explanation:
					'Stopping here does not withdraw the request from your wallet. If you approve it there, it will still go through, and this app will no longer be following it.',
				confirmLabel: 'Stop waiting',
				cancelLabel: 'Keep waiting',
				destructive: true,
			});

			// `false` also arrives when the wallet answered while the question was on
			// screen (see the withdrawal in `set`), which is the same conclusion: the
			// run is no longer waiting on anything, so there is nothing to abandon.
			if (stop) cancelRun();
		},
	};

	return flow;
}
