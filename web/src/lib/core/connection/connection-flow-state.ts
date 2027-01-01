import {derived, get, readable, writable, type Readable} from 'svelte/store';
import type {Component} from 'svelte';
import type {
	AnyConnectionStore,
	Connection,
	UnderlyingEthereumProvider,
} from '@etherplay/connect';
import type {OverlayRegistry} from '#lib/core/ui/overlay/index.js';
import {
	walletEntryMode,
	resolveSignInAddress,
	hasSwappedAccount,
	signInAdoptingSwap,
	signInToAccount,
	combinesAccountChoiceWithSignIn,
	effectiveAccountSelection,
	chainSwitchCopy,
	networkModalOpen,
	walletBeingConnected,
	pickerMayOpen,
	retryWalletConnection,
	type ChainSwitchCopy,
	type WalletEntryMode,
} from './connection-flow';
import {
	createWalletActivity,
	inertActivityLedger,
	type ActivityLedger,
	type WalletActivity,
} from './wallet-activity';
import {stopWaitingPromptFor} from './overlays';
import {connectionFailureView, type ConnectionFailureView} from './refusal';
import {
	addressUnavailableView,
	type AddressUnavailableView,
} from './address-unavailable';
import {createKeyboardGate} from './keyboard';
import type {SignInChoice} from './sign-in-choice';

/**
 * The connection flow's state, headless (conquest-seams CB2a).
 *
 * Everything `ConnectionFlow.svelte` used to derive inside itself: which of its
 * modals is open, the UI state it keeps beside the connection (the wallet
 * picker, the account picked in the combined choose-and-sign-in, whether that
 * sign-in is in flight, the wallet a failed attempt was waiting on), what each
 * modal says, and every action a modal offers. The component now only renders
 * from this, and an app that draws a step its own way (`views`, see
 * `ConnectionFlow.svelte`) renders from the same store, so it can never
 * disagree with core about which step is up.
 *
 * Imports nothing of the app's (ADR-0005, `work` branch): what it needs from
 * the app context (the overlay registry, whether this is a dev build) is
 * passed in.
 */

/** The value the connection store emits (`$connection`). */
export type ConnectionValue = Connection<UnderlyingEthereumProvider>;

/**
 * Core's modals, one key each, in the order core declares them. Declaration
 * order is stacking order within the system layer (core/ui/modal/modal.svelte),
 * so this list is also the order the flow renders them in.
 */
export const CONNECTION_FLOW_MODALS = [
	/** "Waiting for Wallet Connection...": the wallet was asked to connect. */
	'waitingForConnection',
	/** A failed attempt resting on the connection, with its reason. */
	'failure',
	/** The wallet is on another account than an action needs (an instruction). */
	'addressNeeded',
	/** The sign-in choice: email, the wallet entry, the dev shortcut. */
	'chooser',
	/** The wallet list opened from the chooser's "Connect a Wallet". */
	'walletPicker',
	/** Confirm the connected account and sign in. */
	'confirmSignIn',
	/** A multi-account wallet: pick the account (and sign in, under a sign-in target). */
	'chooseAccount',
	/** "Please sign": the signature request is with the wallet. */
	'waitingForSignature',
	/** The wallet host's popup is open (or was closed without an answer). */
	'popup',
	/** "Confirm the request in your wallet", with Unlock for a locked wallet. */
	'walletPrompt',
	/** The escape hatch's question: stop waiting for the wallet? */
	'stopWaiting',
	/** The wallet is on another network. */
	'networkSwitch',
] as const;

export type ConnectionFlowModal = (typeof CONNECTION_FLOW_MODALS)[number];

export type ConnectionFlowValue = {
	/** The connection's own value, for what a view shows of it (wallets, accounts, the popup). */
	connection: ConnectionValue;
	/** Which modal is open now. Exactly the conditions core's modals open on. */
	open: Record<ConnectionFlowModal, boolean>;
	/** Whether the chooser offers sign-in options besides wallets (email under a sign-in target). */
	hasOtherSignInOptions: boolean;
	/** How the chooser presents the wallets: none, one button, a list, or behind a button. */
	walletEntry: WalletEntryMode;
	/** Whether the wallet picker is open (UI state; the connection stays where it is). */
	walletPickerOpen: boolean;
	/** The account a sign-in adopts (follows a swap in the wallet). */
	signInAddress: `0x${string}` | undefined;
	/** Whether the user swapped their active account while on the confirm screen. */
	swappedAccount: boolean;
	/** Whether choosing an account and signing in are one step (a sign-in target). */
	combinedChooseAndSignIn: boolean;
	/** The account the combined chooser has selected (the wallet's first, until one is picked). */
	selectedAccount: `0x${string}` | undefined;
	/** The combined choose-and-sign-in is in flight (hides the confirm modal meanwhile). */
	signingInFromChooser: boolean;
	/** What a resting failure says, or undefined. */
	failure: ConnectionFailureView | undefined;
	/** What the wrong-account instruction says, or undefined. */
	addressNeeded: AddressUnavailableView | undefined;
	/** The network-switch modal's words. */
	chainSwitch: ChainSwitchCopy;
	/** The app's network, as the network switch names it. */
	chainName: string;
	/** Whether a stray click or ESC may cancel the flow (from wallet-activity). */
	dismissable: boolean;
	/** Whether this moment traps the user, so the escape hatch is offered. */
	escapable: boolean;
	/** The escape hatch's words. */
	escapeCopy: WalletActivity['escapeCopy'];
	/** The wallet prompt's words. */
	promptCopy: WalletActivity['promptCopy'];
	/** Whether the wallet prompt offers Unlock. */
	unlockable: boolean;
	/** Whether to offer the dev stack's mnemonic shortcut. */
	dev: boolean;
	/**
	 * Whether to offer playing as a guest (`playAsGuest`): undefined where the app
	 * offers none on this page. `known`: this browser has a guest already, whom the
	 * same action goes on as. Theirs is an account of this browser's only, lost with
	 * its data, which a view owes to a player who has none yet.
	 */
	guest: {known: boolean} | undefined;
};

/** Playing as a guest, as the flow is given it (`GuestOffer` of core/auto-account). */
export type ConnectionFlowGuest = {
	/** The guest's wallet, which is no wallet to choose from a list. */
	readonly walletName: string;
	offer(): {known: boolean} | undefined;
	play(): Promise<void>;
	/** While the guest connects: nobody is waited for, so nothing is said of it. */
	connecting: Readable<boolean>;
};

/** The modals about a wallet being waited for, which a guest's never is. */
const WAITING_FOR_A_WALLET: readonly ConnectionFlowModal[] = [
	'waitingForConnection',
	'confirmSignIn',
	'waitingForSignature',
	'walletPrompt',
];

type ConnectionStore = AnyConnectionStore<UnderlyingEthereumProvider>;

export type ConnectionFlowOptions = {
	/** Which connection this flow drives (the escape hatch's overlay is per flow). */
	name: string;
	/** The overlay registry the escape hatch's question opens in. */
	overlays: Pick<OverlayRegistry, 'use'>;
	/** The in-flight ledger, when the app dispatches through this connection (inert otherwise). */
	inFlight?: ActivityLedger;
	/** Whether this is a dev build (offers the mnemonic shortcut). */
	dev?: boolean;
	/**
	 * Whether a sign-in is kept on this device, asked where this flow signs in
	 * (see ./sign-in-choice). Only the connection the app signs in with has one.
	 */
	signInChoice?: SignInChoice;
	/** The site's canonical URL (see `ConnectionFlowState.website`). */
	website?: string;
	/** Where players may be guests. Only the connection the app signs in with has one. */
	guest?: ConnectionFlowGuest;
};

export type ConnectionFlowState = Readable<ConnectionFlowValue> & {
	/** The site's canonical URL, whose page a packaged app hands to a wallet (`./page-address`). */
	readonly website?: string;
	/** Announces the escape hatch's renderer: the flow's component calls it from an effect, and runs what it returns on teardown. */
	registerRenderer(): () => void;
	/** The flow's sign-in choice ("do not ask again"), for a view to offer (KeepSignedIn). */
	readonly signInChoice: SignInChoice | undefined;
	/** Connect the named wallet (and close the wallet picker). */
	connectWallet(name: string): Promise<unknown>;
	/** Sign in by email, once a phone's keyboard has gone (DF15). Only under a sign-in target. */
	signInWithEmail(email: string): void;
	/** Sign in with a provider's login (redirect). Only under a sign-in target. */
	signInWithProvider(id: 'google' | 'facebook'): void;
	/** The dev stack's mnemonic account. Only under a sign-in target. */
	devSignIn(): void;
	/**
	 * Play as the guest of this browser. Only where `$flow.guest` offers it. A
	 * failure is shown by the flow, like any other way in.
	 */
	playAsGuest(): Promise<void>;
	openWalletPicker(): void;
	closeWalletPicker(): void;
	/** Select an account in the combined chooser. */
	chooseAccount(account: `0x${string}`): void;
	/** Adopt the selected account and request the signature, as one action. */
	chooseAndSignIn(): Promise<void>;
	/** The wallet-only picker: this account is the final choice. */
	connectToAddress(account: `0x${string}`): void;
	/** Sign in with the connected account, adopting a swap first. */
	signIn(): Promise<void>;
	/** Reconnect to the wallet the failed attempt was waiting on. */
	retry(): void;
	clearError(): void;
	acknowledgeAddressUnavailable(): void;
	unlock(): void;
	switchChain(): void;
	/** A deliberate Cancel. */
	cancel(): void;
	/**
	 * From a sign-in window that was closed: choose how to sign in again. As with
	 * `cancel`, whatever waited for the sign-in is told it was cancelled.
	 */
	backToSignInChoice(): void;
	/** A click away or ESC: offer it only while `dismissable`. */
	dismiss(): void;
	/** Open the escape hatch's question. */
	askStopWaiting(): void;
	/** Close the question: keep waiting. */
	keepWaiting(): void;
	/** Stop waiting (see wallet-activity's `stopWaiting`). */
	stopWaiting(): Promise<unknown>;
};

const DEV_MNEMONIC =
	'test test test test test test test test test test test junk';

export function createConnectionFlowState(
	connection: ConnectionStore,
	{
		name,
		overlays,
		inFlight,
		dev = false,
		signInChoice,
		website,
		guest,
	}: ConnectionFlowOptions,
): ConnectionFlowState {
	// The escape hatch (ADR-0004, `work` branch). A PROMPT overlay opened from
	// inside a SYSTEM overlay: the waiting modal stays, because the wallet really
	// is still holding the request, and this asks on top of it.
	const stopWaitingOverlay = overlays.use(stopWaitingPromptFor(name));

	// ONE answer about the wallet, derived in wallet-activity.ts from all three
	// sources that know something (the library's pending requests, the app's own
	// dispatch count, and what the user has already given up on).
	const walletActivity = createWalletActivity({
		connection: {subscribe: (run) => connection.subscribe(run)},
		inFlight: inFlight ?? inertActivityLedger(),
		cancelConnection: () => connection.cancel(),
	});

	// UI state beside the connection.
	const walletPickerOpen = writable(false);
	const chosenAccount = writable<`0x${string}` | undefined>(undefined);
	const signingInFromChooser = writable(false);
	// "Try again" reconnects to the wallet the failed attempt was waiting on,
	// which the resting step no longer names: remembered while it is named.
	let attemptedWallet: string | undefined;
	const rememberAttempt = (value: ConnectionValue) => {
		const wallet = walletBeingConnected(value);
		if (wallet) attemptedWallet = wallet;
	};

	// Whether the chooser offers sign-in options besides wallets. Structural:
	// read from the connection store's own properties, never from its value.
	const hasOtherSignInOptions =
		connection.targetStep == 'SignedIn' && !connection.walletOnly;
	const combinedChooseAndSignIn = combinesAccountChoiceWithSignIn(connection);

	const value = derived(
		[
			connection,
			walletActivity,
			walletPickerOpen,
			chosenAccount,
			signingInFromChooser,
			stopWaitingOverlay,
			guest?.connecting ?? readable(false),
		],
		([
			$connection,
			$activity,
			$walletPickerOpen,
			$chosenAccount,
			$signingInFromChooser,
			$stopWaiting,
			$guestConnecting,
		]): ConnectionFlowValue => {
			rememberAttempt($connection);
			const failure = connectionFailureView($connection.error);
			// The pickers wait for the failure modal: see pickerMayOpen.
			const choosing = pickerMayOpen($connection, !!failure);
			const addressNeeded = addressUnavailableView(
				$connection.addressUnavailable,
			);
			const step = $connection.step;
			const wallets = guest
				? $connection.wallets.filter(({info}) => info.name !== guest.walletName)
				: $connection.wallets;
			const open: ConnectionFlowValue['open'] = {
				waitingForConnection: step == 'WaitingForWalletConnection',
				failure:
					!!failure &&
					(step === 'Idle' ||
						step === 'MechanismToChoose' ||
						step === 'WalletToChoose'),
				addressNeeded: !!addressNeeded,
				chooser: choosing,
				walletPicker: $walletPickerOpen && choosing,
				confirmSignIn:
					connection.targetStep !== 'WalletConnected' &&
					step === 'WalletConnected' &&
					!$signingInFromChooser,
				chooseAccount: step === 'ChooseWalletAccount',
				waitingForSignature: step === 'WaitingForSignature',
				popup: step === 'PopupLaunched',
				walletPrompt: $activity.promptUser,
				stopWaiting: $stopWaiting.open,
				networkSwitch: networkModalOpen(
					$connection,
					connection.isTargetStepReached($connection),
				),
			};
			if ($guestConnecting)
				for (const modal of WAITING_FOR_A_WALLET) open[modal] = false;
			return {
				connection: guest ? {...$connection, wallets} : $connection,
				open,
				hasOtherSignInOptions,
				walletEntry: walletEntryMode(wallets, hasOtherSignInOptions),
				walletPickerOpen: $walletPickerOpen,
				signInAddress: resolveSignInAddress($connection),
				swappedAccount: hasSwappedAccount($connection),
				combinedChooseAndSignIn,
				selectedAccount:
					$connection.step === 'ChooseWalletAccount'
						? effectiveAccountSelection(
								$connection.wallet.accounts,
								$chosenAccount,
							)
						: undefined,
				signingInFromChooser: $signingInFromChooser,
				failure,
				addressNeeded,
				chainSwitch: chainSwitchCopy($connection),
				// `?.`: a test's stand-in connection may carry no chain info
				chainName: connection.chainInfo?.name || `Chain ${connection.chainId}`,
				dismissable: $activity.dismissable,
				escapable: $activity.escapable,
				escapeCopy: $activity.escapeCopy,
				promptCopy: $activity.promptCopy,
				unlockable: $activity.unlockable,
				dev,
				guest: guest?.offer(),
			};
		},
	);

	// The question dies with its subject. If the wallet answers while the user is
	// reading "stop waiting for your wallet?" (they approved it in the other
	// window, or rejected it), the waiting modal underneath closes and the
	// question is about nothing. Through close(), like every other dismissal, so
	// the history entry it pushed comes back. Live for as long as the flow is
	// read, which is as long as its component is mounted.
	const store = readable<ConnectionFlowValue>(undefined as never, (set) => {
		const stopValue = value.subscribe(set);
		const stopClosing = derived(
			[walletActivity, stopWaitingOverlay],
			([$activity, $stopWaiting]) => !$activity.escapable && $stopWaiting.open,
		).subscribe((orphaned) => {
			if (orphaned) stopWaitingOverlay.close();
		});
		return () => {
			stopClosing();
			stopValue();
		};
	});

	// One per flow: a second submit while the keyboard goes is ignored (DF15).
	const whenKeyboardGone = createKeyboardGate(
		typeof window === 'undefined' ? undefined : window,
	);

	// what goes wrong is said on the connection, or by the app, which made the guest
	const goOnAsGuest = () =>
		guest?.play().catch((error) => console.error('no guest to play as', error));
	async function playAsGuest() {
		// the page may have changed under an open choice
		if (!guest?.offer()) return;
		walletPickerOpen.set(false);
		await goOnAsGuest();
	}

	return {
		subscribe: store.subscribe,
		website,
		registerRenderer: () => stopWaitingOverlay.registerRenderer(),
		signInChoice,
		connectWallet(wallet) {
			walletPickerOpen.set(false);
			return connection.connect({type: 'wallet', name: wallet});
		},
		signInWithEmail(email) {
			// the narrowing is what lets `connect` take an email mechanism
			if (connection.targetStep == 'SignedIn' && !connection.walletOnly) {
				// the keyboard goes before the popup opens (DF15, keyboard.ts)
				whenKeyboardGone(() =>
					connection.connect({type: 'email', mode: 'otp', email}),
				);
			}
		},
		signInWithProvider(id) {
			if (connection.targetStep == 'SignedIn' && !connection.walletOnly) {
				connection.connect({type: 'oauth', provider: {id}, usePopup: false});
			}
		},
		devSignIn() {
			if (connection.targetStep == 'SignedIn' && !connection.walletOnly) {
				connection.connect({
					type: 'mnemonic',
					mnemonic: DEV_MNEMONIC,
					index: undefined,
				});
			}
		},
		playAsGuest,
		openWalletPicker: () => walletPickerOpen.set(true),
		closeWalletPicker: () => walletPickerOpen.set(false),
		chooseAccount: (account) => chosenAccount.set(account),
		async chooseAndSignIn() {
			const selected = get(store).selectedAccount;
			if (!selected) return;
			signingInFromChooser.set(true);
			try {
				await signInToAccount(connection, selected);
			} catch {
				// Cancelled / rejected / timed out: the store settles on its own step
				// (e.g. WalletConnected -> the confirm screen serves as the fallback).
			} finally {
				signingInFromChooser.set(false);
				chosenAccount.set(undefined);
			}
		},
		connectToAddress: (account) => connection.connectToAddress(account),
		signIn: () => signInAdoptingSwap(connection),
		retry() {
			if (!guest || attemptedWallet !== guest.walletName)
				return retryWalletConnection(connection, attemptedWallet);
			// wherever they are: a private link brings a guest to any page
			connection.clearError();
			void goOnAsGuest();
		},
		clearError: () => connection.clearError(),
		acknowledgeAddressUnavailable: () =>
			connection.acknowledgeAddressUnavailable(),
		unlock: () => connection.unlock(),
		switchChain: () => connection.switchWalletChain(),
		cancel: () => connection.cancel(),
		backToSignInChoice: () => connection.back('MechanismToChoose'),
		dismiss: () => connection.cancel(),
		askStopWaiting: () => stopWaitingOverlay.open(),
		keepWaiting: () => stopWaitingOverlay.close(),
		stopWaiting() {
			stopWaitingOverlay.close();
			return walletActivity.stopWaiting();
		},
	};
}

/** What every view of the flow is given: the state, and whether its modal shows now. */
export type ConnectionFlowViewProps = {
	flow: ConnectionFlowState;
	open: boolean;
};

export type ConnectionFlowViewComponent = Component<ConnectionFlowViewProps>;

/**
 * An app's view for one of core's modals: a component, or a component with
 * when it takes the modal (`shows`, false hands it back to core's, at run time)
 * and which of core's modals it restates and so hides while it shows
 * (`covers`). See `ConnectionFlow.svelte`'s `views` prop for the contract.
 */
export type ConnectionFlowView =
	| ConnectionFlowViewComponent
	| {
			component: ConnectionFlowViewComponent;
			shows?: Readable<boolean>;
			covers?: readonly ConnectionFlowModal[];
	  };

export type ConnectionFlowViews = Partial<
	Record<ConnectionFlowModal, ConnectionFlowView>
>;

/** One mounted view: core's for a modal, or the app's beside it. */
export type ConnectionFlowSlot = {
	key: ConnectionFlowModal;
	core: boolean;
	component: ConnectionFlowViewComponent;
	open: boolean;
};

const ALWAYS = readable(true);

/**
 * Which view renders each modal, and whether it shows now.
 *
 * Core's view of every modal stays mounted, in core's order, exactly as before
 * (the parity record holds it to that). An app's view for a modal is mounted
 * right after core's, and while it shows, core's for that modal is closed; while
 * its `shows` is false, core's takes the modal back. A showing view also closes
 * whatever it `covers`, and only while its own modal is open.
 */
export function connectionFlowSlots(
	state: Readable<{open: Record<ConnectionFlowModal, boolean>}>,
	core: Record<ConnectionFlowModal, ConnectionFlowViewComponent>,
	views: ConnectionFlowViews | undefined,
): Readable<ConnectionFlowSlot[]> {
	const entries = CONNECTION_FLOW_MODALS.flatMap((key) => {
		const view = views?.[key];
		if (!view) return [];
		return typeof view === 'function'
			? [{key, component: view, shows: ALWAYS, covers: []}]
			: [
					{
						key,
						component: view.component,
						shows: view.shows ?? ALWAYS,
						covers: view.covers ?? [],
					},
				];
	});
	return derived(
		[state, ...entries.map((entry) => entry.shows)],
		([$modals, ...$shows]) => {
			const showing = new Map<ConnectionFlowModal, boolean>();
			entries.forEach((entry, i) => showing.set(entry.key, !!$shows[i]));
			const covered = new Set<ConnectionFlowModal>();
			for (const entry of entries) {
				if (showing.get(entry.key) && $modals.open[entry.key])
					for (const key of entry.covers) covered.add(key);
			}
			return CONNECTION_FLOW_MODALS.flatMap((key) => {
				const open = $modals.open[key] && !covered.has(key);
				const entry = entries.find((e) => e.key === key);
				const taken = !!entry && !!showing.get(key);
				const coreSlot: ConnectionFlowSlot = {
					key,
					core: true,
					component: core[key],
					open: open && !taken,
				};
				return entry
					? [
							coreSlot,
							{
								key,
								core: false,
								component: entry.component,
								open: open && taken,
							},
						]
					: [coreSlot];
			});
		},
	);
}
