<script lang="ts">
	import Address from '#lib/core/ui/ethereum/Address.svelte';
	import EthereumAvatar from '#lib/core/ui/ethereum/EthereumAvatar.svelte';
	import {Button} from '#lib/core/ui/button/index.js';
	import type {
		AnyConnectionStore,
		UnderlyingEthereumProvider,
	} from '@etherplay/connect';
	import * as Modal from '#lib/core/ui/modal/index.js';
	import BasicModal from '../ui/modal/basic-modal.svelte';
	import NoWalletFlow from './NoWalletFlow.svelte';
	import KeepSignedIn from './KeepSignedIn.svelte';
	import type {SignInChoice} from './sign-in-choice';
	import GoogleIcon from '#lib/core/ui/oauth/GoogleIcon.svelte';
	import FacebookIcon from '#lib/core/ui/oauth/FacebookIcon.svelte';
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
	} from './connection-flow';
	import {
		createWalletActivity,
		inertActivityLedger,
		type ActivityLedger,
	} from './wallet-activity';
	import {stopWaitingPromptFor} from './overlays';
	import {connectionFailureView} from './refusal';
	import {addressUnavailableView} from './address-unavailable';
	import {createKeyboardGate} from './keyboard';
	import {untrack} from 'svelte';
	import {dev, getAppContext} from '#lib';

	interface Props {
		connection: AnyConnectionStore<UnderlyingEthereumProvider>;
		/**
		 * Which connection this flow drives, for anything that must be per flow.
		 *
		 * An app can render more than one of these (a separate payment rail has its
		 * own connection, and a step needing the user must appear for it too), and
		 * an overlay's label IS its identity in the registry, so two flows sharing
		 * one label share one escape-hatch overlay.
		 */
		name?: string;
		/**
		 * The in-flight ledger for the connection THIS flow drives, when the app
		 * dispatches through it.
		 *
		 * INERT BY DEFAULT, and that default is the safe one rather than a
		 * convenience. The ledger is app-wide while a flow is per connection, so a
		 * flow handed the app's ledger reports the wallet as busy whenever ANY
		 * connection's wallet is: a second flow then puts an identical "confirm the
		 * request in your wallet" modal on screen for a request that is not its own,
		 * and offers an escape hatch whose `stopWaiting()` releases the OTHER
		 * connection's caller. Opting a flow in is one line at the call site; the
		 * failure is two identical modals and cross-talk between connections.
		 *
		 * THIS APP IS WHERE THAT WAS FOUND. It renders two flows, one for the
		 * account connection and one for the payment rail, and the second one is the
		 * one that takes the default (see context/AcrossPages.svelte and
		 * work/notes/findings/one-ledger-two-connections-two-wallet-modals.md).
		 */
		inFlight?: ActivityLedger;
		/**
		 * Whether a sign-in is kept on this device, asked where this flow signs
		 * in (see ./sign-in-choice). Only the connection the app signs in with
		 * has one.
		 */
		signInChoice?: SignInChoice;
	}

	let {
		connection,
		name = 'connection',
		inFlight,
		signInChoice,
	}: Props = $props();

	// The escape hatch (ADR-0004, `work` branch). A PROMPT overlay opened from
	// inside a SYSTEM overlay: the waiting modal stays, because the wallet really
	// is still holding the request, and this asks on top of it.
	const {overlays} = getAppContext();

	// `untrack` because both of these are STRUCTURAL: which connection this flow
	// is, and whether the app dispatches through it. They are decided by the call
	// site once and cannot meaningfully change under a mounted flow (a new overlay
	// instance mid-life would abandon the one currently open). Svelte is right to
	// warn about reading a prop into a plain const, so this says out loud that the
	// initial value is what was meant, rather than leaving a warning that the next
	// reader has to re-derive an opinion about. Contrast `connection` below, which
	// is read through closures for exactly the opposite reason.
	const stopWaiting = overlays.use(stopWaitingPromptFor(untrack(() => name)));
	$effect(() => stopWaiting.registerRenderer());

	const activityLedger = untrack(() => inFlight) ?? inertActivityLedger();

	// ONE answer about the wallet, derived in wallet-activity.ts from all three
	// sources that know something (the library's pending requests, the app's own
	// dispatch count, and what the user has already given up on). Combining them
	// here, per consumer, is what let them drift far enough apart to cancel a
	// connection with a transaction in flight.
	//
	// Both the store and the cancel are read through closures rather than
	// captured at init. The connection prop never changes identity in practice,
	// but capturing a `$props()` value in a plain const says the opposite, and
	// Svelte is right to warn about it: the day it does change, this would hold
	// the old one. A getter costs nothing and cannot be wrong.
	const walletActivity = createWalletActivity({
		// `invalidate` is dropped because the connection store does not accept one:
		// its `subscribe` takes the run callback alone. `derived` uses `invalidate`
		// upstream for dirty-marking, so losing it can in principle show an
		// intermediate value in a diamond dependency; there is no diamond here (this
		// is the only consumer) and forwarding an argument the store will not take
		// needs a cast, which would hide the day it starts taking one.
		connection: {subscribe: (run) => connection.subscribe(run)},
		inFlight: activityLedger,
		cancelConnection: () => connection.cancel(),
	});

	let escapable = $derived($walletActivity.escapable);
	let escapeCopy = $derived($walletActivity.escapeCopy);

	// The question dies with its subject. If the wallet answers while the user is
	// reading this (they approved it in the other window, or rejected it), the
	// waiting modal underneath closes and "stop waiting for your wallet?" is a
	// question about nothing, left floating over the page. Through close(), like
	// every other dismissal, so the history entry it pushed comes back.
	$effect(() => {
		if (!escapable && $stopWaiting.open) stopWaiting.close();
	});

	let email: string = $state('');
	// One per dialog: a second submit while the keyboard goes is ignored (DF15).
	const whenKeyboardGone = createKeyboardGate(
		typeof window === 'undefined' ? undefined : window,
	);

	// Whether the nested wallet picker (for the multi-wallet case) is open. This
	// is UI-only state: the connection store stays in `WalletToChoose` throughout.
	let walletPickerOpen: boolean = $state(false);

	// Whether to keep blocking the user with "confirm the request in your wallet",
	// and what to say while doing it. The words come from wallet-activity, like the
	// escape hatch's, because since @etherplay/connect 0.10.0 there is a real
	// choice to make: a pending request can name its `purpose` (a delegation is
	// worth naming) and the `account` expected to answer it, which may no longer be
	// the connected one.
	let pendingRequest = $derived($walletActivity.promptUser);
	let promptCopy = $derived($walletActivity.promptCopy);
	// Whether the modal should offer the one action that can move a locked wallet.
	// `unlock()` keeps the step, the account and the wallet, where re-running the
	// flow rebuilds all three; upstream publishes `wallet.status` precisely so an
	// app can tell those apart (their ADR-0002).
	let unlockable = $derived($walletActivity.unlockable);

	// Whether the connect modal offers sign-in options besides wallets (the
	// email input under hosted sign-in). Controls the modal's layout, including
	// whether a multi-wallet list is collapsed behind a button or shown inline.
	// NOTE: the email/dev blocks below still use the inline
	// `connection.targetStep == 'SignedIn' && !connection.walletOnly` check:
	// that expression narrows the store union so `connect` accepts the
	// email/mnemonic mechanisms; this boolean does not narrow.
	let hasOtherSignInOptions = $derived(
		connection.targetStep == 'SignedIn' && !connection.walletOnly,
	);

	// How to present the wallet entry point: none / single / list / collapsed.
	let walletEntry = $derived(
		walletEntryMode($connection.wallets, hasOtherSignInOptions),
	);

	// The account a sign-in should adopt (handles live account swaps), and whether
	// the user swapped their active account while on the confirm screen.
	let signInAddress = $derived(resolveSignInAddress($connection));

	// Whether clicking away (or escape) should tear the flow down.
	//
	// From wallet-activity, like every other question about what the wallet is
	// doing. It used to be the one consumer that still combined the sources by
	// hand, and it wired the answer straight to `connection.cancel()`, so a stray
	// click could disconnect with a transaction in flight.
	//
	// Passed as `undefined` rather than as a guarded handler when dismissal is
	// refused, because Modal.Root derives its affordances from whether it got one
	// (see core/ui/modal/modal.svelte: showCloseButton, interactOutsideBehavior,
	// escapeKeydownBehavior). A handler that decides internally would leave the
	// close X on screen doing nothing and swallow escape silently, which is worse
	// than refusing: it offers an exit that is not there.
	let dismissable = $derived($walletActivity.dismissable);
	const dismiss = () => connection.cancel();
	let swappedAccount = $derived(hasSwappedAccount($connection));

	// The network-switch modal's words. Two prompts, not one, and a third after
	// an add on MetaMask (the account grant): see chainSwitchCopy.
	let chainSwitch = $derived(chainSwitchCopy($connection));

	// What a failed attempt should say. Under @etherplay/connect 0.6.0 the wallet
	// host's own refusals reach the app instead of being flattened into a
	// cancellation, and their messages are written for a developer reading a
	// console, so the wording is decided in core/connection/refusal rather than
	// printed raw. Undefined when nothing is resting on the connection.
	let failure = $derived(connectionFailureView($connection.error));
	// "Try again" reconnects to the wallet the failed attempt was waiting on,
	// which the resting step no longer names: remembered while it is named
	// (see walletBeingConnected).
	let attemptedWallet: string | undefined = $state(undefined);
	$effect(() => {
		const name = walletBeingConnected($connection);
		if (name) attemptedWallet = name;
	});
	const retry = () => retryWalletConnection(connection, attemptedWallet);

	// The pickers wait for the failure modal: see pickerMayOpen.
	let choosing = $derived(pickerMayOpen($connection, !!failure));

	// The wallet cannot act as the account some action needs. Since
	// @etherplay/connect 0.12.0 this RESTS on the connection instead of throwing,
	// so it is rendered here beside the failure modal but deliberately NOT as one:
	// nothing failed, the user is just on another account. See
	// ./address-unavailable for the wording and for why `available` is not a
	// picker.
	let addressNeeded = $derived(
		addressUnavailableView($connection.addressUnavailable),
	);

	// Combined choose+sign-in modal (multi-account wallet under a sign-in
	// target): which row the user explicitly picked (undefined = follow the
	// wallet's active account), and whether an adopt-then-sign action is in
	// flight. The latter also suppresses the separate confirm modal during the
	// transient WalletConnected step between adoption and signature request,
	// which would otherwise flash mid-action.
	let chosenAccount: `0x${string}` | undefined = $state(undefined);
	let signingInFromChooser = $state(false);
	let combinedChooseAndSignIn = $derived(
		combinesAccountChoiceWithSignIn(connection),
	);

	let selectedAccount = $derived(
		$connection.step === 'ChooseWalletAccount'
			? effectiveAccountSelection($connection.wallet.accounts, chosenAccount)
			: undefined,
	);

	async function chooseAndSignIn() {
		if (!selectedAccount) return;
		signingInFromChooser = true;
		try {
			await signInToAccount(connection, selectedAccount);
		} catch {
			// Cancelled / rejected / timed out: the store settles on its own step
			// (e.g. WalletConnected -> the confirm screen serves as the fallback).
		} finally {
			signingInFromChooser = false;
			chosenAccount = undefined;
		}
	}
</script>

<!-- The escape hatch's trigger, on every modal that can be up while the user is
     trapped. A snippet rather than a copy per modal, because a copy per modal is
     how one of them ends up missing and that step becomes the trap this exists
     to remove.

     THAT INCLUDES EVERY MODAL WHOSE `onCancel` IS `dismissable`-GATED, not only
     the waiting ones. Those modals refuse a stray click precisely BECAUSE a
     dispatch is outstanding, so in that state the only exits they offered were
     their own Cancel button, which is `connection.cancel()`: the destructive one
     this whole slice exists to keep away from a transaction in flight. The
     honest exit has to be there too.

     It used to be there by accident: "Wallet Action Required" opened for every
     dispatch and carried the trigger, so something on screen always had it. That
     modal is now raised only for dispatches a human was actually asked about
     (see wallet-activity.ts), which is right, and it means these modals can no
     longer borrow its exit.
     `test/lib/core/connection/escape-hatch-reachable.test.ts` keeps them in
     step. -->
{#snippet escapeHatch()}
	{#if escapable}
		<Button
			variant="ghost"
			class="mt-3 w-full text-xs text-muted-foreground"
			onclick={() => stopWaiting.open()}
		>
			{escapeCopy.trigger}
		</Button>
	{/if}
{/snippet}

<Modal.Root
	layer="system"
	openWhen={$connection.step == 'WaitingForWalletConnection'}
>
	<Modal.Title>Waiting for Wallet Connection...</Modal.Title>
	Please Accept Connection Request...
	{@render escapeHatch()}
</Modal.Root>

<!-- Error display: shows when a connection attempt failed and the flow fell
     back to a resting state (Idle / MechanismToChoose / WalletToChoose) with an
     error. Without this the error is set on the store but never rendered, so a
     fast rejection (e.g. werust's 4100) just flashes the waiting modal and
     silently returns to idle.

     ALSO WHERE A REFUSAL LANDS, since 0.6.0: a declined required permission or
     a blocked cross-origin request now rests here with its reason attached,
     where before it was indistinguishable from a closed popup and showed
     nothing at all. Dismiss is the only action for those, deliberately:
     neither refusal is answered by pressing the same button again. A wallet
     that did not answer in time is, so that one also offers "Try again". -->
<BasicModal
	layer="system"
	title={failure?.title ?? 'Connection Failed'}
	openWhen={!!failure &&
		($connection.step === 'Idle' ||
			$connection.step === 'MechanismToChoose' ||
			$connection.step === 'WalletToChoose')}
	cancel={{label: 'Dismiss', onclick: () => connection.clearError()}}
	confirm={failure?.retry ? {label: 'Try again', onclick: retry} : undefined}
>
	<p class="text-sm wrap-anywhere text-muted-foreground">{failure?.message}</p>
	{#if failure?.detail}
		<!-- Addressed to whoever configured the app rather than to the person
		     reading it, so it is quieter and separate rather than folded into the
		     sentence above. -->
		<p class="mt-2 text-xs wrap-anywhere text-muted-foreground">
			{failure.detail}
		</p>
	{/if}
</BasicModal>

<!-- THE WALLET IS ON THE WRONG ACCOUNT, and this is an instruction, not a
     failure. Two ways out and the user is owed both: switch account in the
     wallet, which the library notices so the pending request carries on with
     nothing to press here, or dismiss, which the library settles as a
     cancellation. Rendered at any step, because the request that raised it can
     come from a connected app (replacing a stuck transaction) rather than from
     the connection flow. -->
<BasicModal
	layer="system"
	title={addressNeeded?.title ?? 'Switch account'}
	openWhen={!!addressNeeded}
	cancel={{
		label: 'Dismiss',
		onclick: () => connection.acknowledgeAddressUnavailable(),
	}}
>
	<p class="text-sm wrap-anywhere text-muted-foreground">
		{addressNeeded?.message}
	</p>
	{#if addressNeeded?.detail}
		<p class="mt-2 text-xs wrap-anywhere text-muted-foreground">
			{addressNeeded.detail}
		</p>
	{/if}
</BasicModal>

<Modal.Root
	layer="system"
	openWhen={choosing}
	onCancel={dismissable ? dismiss : undefined}
	focusDialog
>
	{#if connection.targetStep == 'SignedIn' && !connection.walletOnly}
		<Modal.Title>Sign In</Modal.Title>
		<!-- Email option first: a form, so Enter (or a phone's Go) submits it,
		     and the browser refuses an empty or malformed address. -->
		<form
			class="mb-4 flex flex-col gap-3"
			onsubmit={(event) => {
				event.preventDefault();
				// the keyboard goes before the popup opens (DF15, keyboard.ts)
				whenKeyboardGone(() =>
					connection.connect({
						type: 'email',
						mode: 'otp',
						email,
					}),
				);
			}}
		>
			<input
				bind:value={email}
				type="email"
				autocomplete="email"
				required
				placeholder="Enter your email"
				class="w-full rounded-md border border-input bg-background px-3 py-2 text-base placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none md:text-sm"
			/>
			<Button class="w-full" type="submit">Sign in with Email</Button>
		</form>

		<!-- Social login options -->
		<div class="mb-4 flex flex-col gap-3">
			<Button
				variant="outline"
				class="w-full justify-center gap-3"
				onclick={() =>
					connection.connect({
						type: 'oauth',
						provider: {id: 'google'},
						usePopup: false,
					})}
			>
				<GoogleIcon class="h-5 w-5" />
				<span>Continue with Google</span>
			</Button>
			<Button
				variant="outline"
				class="w-full justify-center gap-3"
				onclick={() =>
					connection.connect({
						type: 'oauth',
						provider: {id: 'facebook'},
						usePopup: false,
					})}
			>
				<FacebookIcon class="h-5 w-5" />
				<span>Continue with Facebook</span>
			</Button>
			<KeepSignedIn choice={signInChoice} kind="hosted" />
		</div>
	{/if}

	<!-- Wallet entry point -->
	{#if walletEntry === 'single'}
		<!-- Exactly one wallet: a single button that connects to it directly. -->
		<Button
			variant="outline"
			class="w-full justify-center gap-3"
			onclick={() =>
				connection.connect({
					type: 'wallet',
					name: $connection.wallets[0].info.name,
				})}
		>
			<div class="h-5 w-5 shrink-0 overflow-hidden rounded-full">
				<img
					src={$connection.wallets[0].info.icon}
					alt={$connection.wallets[0].info.name}
					class="h-full w-full object-contain"
				/>
			</div>
			<span>Connect {$connection.wallets[0].info.name}</span>
		</Button>
	{:else if walletEntry === 'collapsed'}
		<!-- Several wallets sharing the modal with other sign-in options: one
		     button that opens the wallet picker. -->
		<Button
			variant="outline"
			class="w-full justify-center gap-3"
			onclick={() => (walletPickerOpen = true)}
		>
			<span>Connect a Wallet</span>
		</Button>
	{:else if walletEntry === 'list'}
		<!-- Several wallets and nothing else to offer (wallet-only auth): show
		     the list directly, no intermediate button. -->
		<Modal.Title>
			{$connection.wallets.length} wallets available, choose one
		</Modal.Title>
		<div
			class="flex max-h-[50vh] flex-col gap-2 overflow-y-auto rounded-md border border-input bg-muted/50 p-2"
		>
			{#each $connection.wallets as wallet}
				<button
					class="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground"
					onclick={() =>
						connection.connect({type: 'wallet', name: wallet.info.name})}
				>
					<div class="h-6 w-6 shrink-0 overflow-hidden rounded-full">
						<img
							src={wallet.info.icon}
							alt={wallet.info.name}
							class="h-full w-full object-contain"
						/>
					</div>
					<div class="flex flex-col">
						<span class="text-sm font-medium">{wallet.info.name}</span>
						{#if wallet.info.name === 'Burner Wallet'}
							<span class="text-xs text-amber-600 dark:text-amber-400">
								⚠️ Stored in clear text. Do not use with real funds.
							</span>
						{/if}
					</div>
				</button>
			{/each}
		</div>
	{:else}
		<NoWalletFlow secondary={hasOtherSignInOptions} />
	{/if}

	<!-- The dialog's ONE Cancel, the no-wallet layout's included: NoWalletFlow
	     draws none of its own (it once did, beside this one). `cancel`, not
	     `dismiss`: a Cancel BUTTON is a deliberate act; only clicking away is
	     second-guessed. -->
	{#if !hasOtherSignInOptions}
		<Button
			variant="outline"
			class="mt-3 w-full"
			onclick={() => connection.cancel()}
		>
			Cancel
		</Button>
	{/if}

	{#if dev && connection.targetStep == 'SignedIn' && !connection.walletOnly}
		<!-- Dev option -->
		<Button
			variant="ghost"
			class="mt-2 w-full text-xs text-muted-foreground"
			onclick={() =>
				connection.connect({
					type: 'mnemonic',
					mnemonic:
						'test test test test test test test test test test test junk',
					index: undefined,
				})}
		>
			Dev Mode
		</Button>
	{/if}

	{@render escapeHatch()}
</Modal.Root>

<!-- Wallet picker (multi-wallet case): opened from the "Connect a Wallet" button. -->
<Modal.Root
	layer="system"
	openWhen={walletPickerOpen && choosing}
	onCancel={() => (walletPickerOpen = false)}
>
	<Modal.Title>
		{$connection.wallets.length} wallet{$connection.wallets.length > 1
			? 's'
			: ''} available, choose one
	</Modal.Title>
	<div class="flex flex-col gap-3 py-2">
		<div
			class="flex max-h-[50vh] flex-col gap-2 overflow-y-auto rounded-md border border-input bg-muted/50 p-2"
		>
			{#each $connection.wallets as wallet}
				<button
					class="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground"
					onclick={() => {
						walletPickerOpen = false;
						connection.connect({type: 'wallet', name: wallet.info.name});
					}}
				>
					<div class="h-6 w-6 shrink-0 overflow-hidden rounded-full">
						<img
							src={wallet.info.icon}
							alt={wallet.info.name}
							class="h-full w-full object-contain"
						/>
					</div>
					<div class="flex flex-col">
						<span class="text-sm font-medium">{wallet.info.name}</span>
						{#if wallet.info.name === 'Burner Wallet'}
							<span class="text-xs text-amber-600 dark:text-amber-400">
								⚠️ Stored in clear text. Do not use with real funds.
							</span>
						{/if}
					</div>
				</button>
			{/each}
		</div>
		<Button
			variant="outline"
			class="w-full"
			onclick={() => (walletPickerOpen = false)}
		>
			Back
		</Button>
	</div>
</Modal.Root>

<!-- Confirm the connected account and sign in. For a single-account wallet this
     is the "confirm this account" step; for multi-account it follows the picker.
     Handles a live account swap: if the user changes their active account in
     the wallet UI, `signInAddress` reflects it and Sign In adopts it first. -->
<Modal.Root
	layer="system"
	openWhen={connection.targetStep !== 'WalletConnected' &&
		$connection.step === 'WalletConnected' &&
		!signingInFromChooser}
	onCancel={dismissable ? dismiss : undefined}
>
	<Modal.Title>Confirm sign in</Modal.Title>
	<Modal.Description>
		Sign a message with this account to sign in. Accepting the message gives
		this app access to the account, so only accept on websites you trust.
	</Modal.Description>

	{#if signInAddress}
		<div
			class="my-4 flex items-center gap-3 rounded-md border border-input bg-muted/50 px-3 py-2.5"
		>
			<div
				class="h-8 w-8 shrink-0 overflow-hidden rounded-full *:h-full *:w-full"
			>
				<EthereumAvatar address={signInAddress} />
			</div>
			<div class="flex flex-col">
				<Address value={signInAddress} />
				{#if swappedAccount}
					<span class="text-xs text-muted-foreground">
						Using your currently selected account.
					</span>
				{/if}
			</div>
		</div>
	{/if}

	<KeepSignedIn choice={signInChoice} kind="wallet" />

	<Modal.Footer>
		<Button variant="outline" onclick={() => connection.cancel()}>Cancel</Button
		>
		<Button onclick={() => signInAdoptingSwap(connection)}>Sign In</Button>
	</Modal.Footer>

	{@render escapeHatch()}
</Modal.Root>

<!-- Account choice (multi-account wallet). Two presentations:
     - sign-in target: a combined "choose + confirm sign in" modal, so picking
       an account and confirming it are ONE step instead of two back-to-back
       modals. Rows select (highlight); the Sign In button adopts the selected
       account and requests the signature in a single action.
     - wallet-only target: the plain picker, where clicking a row IS the final
       action (no signature follows). -->
<Modal.Root
	layer="system"
	openWhen={$connection.step === 'ChooseWalletAccount'}
	onCancel={dismissable ? dismiss : undefined}
>
	{#if $connection.step == 'ChooseWalletAccount'}
		<!-- ASSERT ChooseWalletAccount -->
		{#if combinedChooseAndSignIn}
			<Modal.Title>Confirm sign in</Modal.Title>
			<Modal.Description>
				Choose an account and sign a message with it to sign in. Accepting the
				message gives this app access to the account, so only accept on websites
				you trust.
			</Modal.Description>
			<div class="flex flex-col gap-3 py-2">
				<div
					class="flex max-h-[50vh] flex-col gap-2 overflow-y-auto rounded-md border border-input bg-muted/50 p-2"
				>
					{#each $connection.wallet.accounts as account}
						<button
							class="flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground {selectedAccount ===
							account
								? 'border-primary bg-accent/50'
								: 'border-transparent'}"
							disabled={signingInFromChooser}
							onclick={() => (chosenAccount = account)}
						>
							<div
								class="h-6 w-6 shrink-0 overflow-hidden rounded-full *:h-full *:w-full"
							>
								<EthereumAvatar address={account} />
							</div>
							<!-- No copy button: this row IS a button, and a button inside a
							     button is invalid HTML whose inner click a browser may drop
							     (QA F2). Picking is what this row is for; copying is offered
							     in the navbar panel once connected. -->
							<Address value={account} showCopy={false} />
						</button>
					{/each}
				</div>

				<KeepSignedIn choice={signInChoice} kind="wallet" />

				<Modal.Footer>
					<Button
						variant="outline"
						disabled={signingInFromChooser}
						onclick={() => connection.cancel()}
					>
						Cancel
					</Button>
					<Button
						disabled={!selectedAccount || signingInFromChooser}
						onclick={chooseAndSignIn}
					>
						{signingInFromChooser ? 'Signing in...' : 'Sign In'}
					</Button>
				</Modal.Footer>
			</div>
		{:else}
			<Modal.Title>
				{$connection.wallet.accounts.length} account{$connection.wallet.accounts
					.length > 1
					? 's'
					: ''} available, choose one
			</Modal.Title>
			<div class="flex flex-col gap-3 py-2">
				<div
					class="flex max-h-[50vh] flex-col gap-2 overflow-y-auto rounded-md border border-input bg-muted/50 p-2"
				>
					{#each $connection.wallet.accounts as account}
						<button
							class="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground"
							onclick={() => connection.connectToAddress(account)}
						>
							<div
								class="h-6 w-6 shrink-0 overflow-hidden rounded-full *:h-full *:w-full"
							>
								<EthereumAvatar address={account} />
							</div>
							<!-- No copy button: this row IS a button, and a button inside a
							     button is invalid HTML whose inner click a browser may drop
							     (QA F2). Picking is what this row is for; copying is offered
							     in the navbar panel once connected. -->
							<Address value={account} showCopy={false} />
						</button>
					{/each}
				</div>

				<Button
					variant="outline"
					class="w-full"
					onclick={() => connection.cancel()}
				>
					Cancel
				</Button>
			</div>
		{/if}
	{/if}

	{@render escapeHatch()}
</Modal.Root>

<BasicModal
	layer="system"
	openWhen={$connection.step === 'WaitingForSignature'}
	title="Please sign"
	onCancel={dismissable ? dismiss : undefined}
>
	<p>Please accept the signature request...</p>
	{@render escapeHatch()}
</BasicModal>

<BasicModal
	layer="system"
	title="Please wait..."
	openWhen={$connection.step === 'PopupLaunched'}
>
	{#if $connection.step === 'PopupLaunched'}
		<!-- ASSERT PopupLaunched -->
		{#if $connection.popupClosed}
			<p>Popup seems to be closed without giving response.</p>
			<Button class="btn btn-primary" onclick={() => connection.cancel()}
				>abort</Button
			>
		{:else}
			<p>please follow instruction...</p>
			{@render escapeHatch()}
		{/if}
	{/if}
</BasicModal>

<!-- Pending Wallet Request Modal -->
<BasicModal layer="system" title={promptCopy.title} openWhen={pendingRequest}>
	<div class="flex flex-col items-center gap-4 py-4">
		<svg
			class="h-12 w-12 animate-pulse text-primary"
			fill="none"
			viewBox="0 0 24 24"
			stroke="currentColor"
			stroke-width="1.5"
		>
			<path
				stroke-linecap="round"
				stroke-linejoin="round"
				d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
			/>
		</svg>
		<p class="text-center text-sm text-muted-foreground">
			{promptCopy.body}
		</p>
		{#if unlockable}
			<Button class="w-full" onclick={() => connection.unlock()}>Unlock</Button>
		{/if}
	</div>
	{@render escapeHatch()}
</BasicModal>

<!-- The escape hatch itself. Deliberately NOT a Cancel button: the app cannot
     take back a request the wallet already has, and a control that implies it
     can is worse than no control at all. Every word comes from
     wallet-activity.ts's escapeHatchCopy. -->
<BasicModal
	layer="system"
	openWhen={$stopWaiting.open}
	title={escapeCopy.title}
	onCancel={() => stopWaiting.close()}
	cancel={{label: escapeCopy.dismiss, onclick: () => stopWaiting.close()}}
	confirm={{
		label: escapeCopy.confirm,
		onclick: () => {
			stopWaiting.close();
			void walletActivity.stopWaiting();
		},
	}}
>
	<p class="text-sm text-muted-foreground">{escapeCopy.body}</p>
</BasicModal>

<!-- Network Switch Modal -->
<Modal.Root
	layer="system"
	openWhen={networkModalOpen(
		$connection,
		connection.isTargetStepReached($connection),
	)}
	onCancel={dismissable ? dismiss : undefined}
>
	<Modal.Title>{chainSwitch.title}</Modal.Title>
	<Modal.Description>
		{chainSwitch.description}
	</Modal.Description>

	<div class="my-6 flex flex-col items-center gap-4">
		<!-- Network Switch Visual -->
		<div class="flex w-full items-center justify-center gap-3">
			<!-- Current Network -->
			<div class="flex flex-col items-center gap-2">
				<div
					class="flex h-14 w-14 items-center justify-center rounded-full bg-muted/50 ring-2 ring-destructive/50"
				>
					<svg
						class="h-7 w-7 text-muted-foreground"
						fill="none"
						viewBox="0 0 24 24"
						stroke="currentColor"
						stroke-width="1.5"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							d="M12 21a9.004 9.004 0 008.716-6.747M12 21a9.004 9.004 0 01-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 017.843 4.582M12 3a8.997 8.997 0 00-7.843 4.582m15.686 0A11.953 11.953 0 0112 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0121 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0112 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 013 12c0-1.605.42-3.113 1.157-4.418"
						/>
					</svg>
				</div>
				<span class="text-xs text-muted-foreground">Current</span>
			</div>

			<!-- Arrow -->
			<div class="flex flex-col items-center">
				<svg
					class="h-6 w-6 text-primary {$connection.wallet?.switchingChain
						? 'animate-pulse'
						: ''}"
					fill="none"
					viewBox="0 0 24 24"
					stroke="currentColor"
					stroke-width="2"
				>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3"
					/>
				</svg>
			</div>

			<!-- Target Network -->
			<div class="flex flex-col items-center gap-2">
				<div
					class="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 ring-2 ring-primary"
				>
					<svg
						class="h-7 w-7 text-primary"
						fill="none"
						viewBox="0 0 24 24"
						stroke="currentColor"
						stroke-width="1.5"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							d="M12 21a9.004 9.004 0 008.716-6.747M12 21a9.004 9.004 0 01-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 017.843 4.582M12 3a8.997 8.997 0 00-7.843 4.582m15.686 0A11.953 11.953 0 0112 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0121 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0112 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 013 12c0-1.605.42-3.113 1.157-4.418"
						/>
					</svg>
				</div>
				<span class="text-xs font-medium text-primary"
					>{connection.chainInfo.name || `Chain ${connection.chainId}`}</span
				>
			</div>
		</div>

		<!-- Info Text. Says which of the TWO chain prompts is up: a wallet that has
		     never seen this network is asked to ADD it before it can be asked to
		     switch, and calling both "the network switch" describes something other
		     than what the wallet is showing (see chainSwitchCopy). -->
		<p
			class="text-center text-sm text-muted-foreground"
			data-testid="chain-switch-hint"
		>
			{chainSwitch.hint}
		</p>
	</div>

	<Modal.Footer>
		<Button
			variant="outline"
			onclick={() => connection.cancel()}
			disabled={chainSwitch.busy}
		>
			Cancel
		</Button>
		<Button
			onclick={() => connection.switchWalletChain()}
			disabled={chainSwitch.busy}
		>
			{#if chainSwitch.busy}
				<svg class="mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
					<circle
						class="opacity-25"
						cx="12"
						cy="12"
						r="10"
						stroke="currentColor"
						stroke-width="4"
					/>
					<path
						class="opacity-75"
						fill="currentColor"
						d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
					/>
				</svg>
			{/if}
			{chainSwitch.action}
		</Button>
	</Modal.Footer>

	{@render escapeHatch()}
</Modal.Root>
