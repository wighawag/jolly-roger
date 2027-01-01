<script lang="ts">
	import {Button} from '#lib/core/ui/button/index.js';
	import * as Modal from '#lib/core/ui/modal/index.js';
	import NoWalletFlow from '../NoWalletFlow.svelte';
	import KeepSignedIn from '../KeepSignedIn.svelte';
	import GoogleIcon from '#lib/core/ui/oauth/GoogleIcon.svelte';
	import FacebookIcon from '#lib/core/ui/oauth/FacebookIcon.svelte';
	import EscapeHatch from './EscapeHatch.svelte';
	import GuestEntry from './GuestEntry.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();

	// What the user is typing: UI state, the store only sees it on submit.
	let email: string = $state('');
</script>

<!-- The sign-in choice. Its layout follows `hasOtherSignInOptions` (the email
     input under hosted sign-in), including whether a multi-wallet list is
     collapsed behind a button or shown inline (`walletEntry`). -->
<Modal.Root
	layer="system"
	openWhen={open}
	onCancel={$flow.dismissable ? () => flow.dismiss() : undefined}
	onClose={$flow.escapable ? () => flow.askStopWaiting() : undefined}
	focusDialog
>
	{#if $flow.hasOtherSignInOptions}
		<Modal.Title>Sign In</Modal.Title>
		<!-- First, or a small phone has to scroll to find it -->
		<GuestEntry {flow} divider="or sign in" />
		<!-- Email option first: a form, so Enter (or a phone's Go) submits it,
		     and the browser refuses an empty or malformed address. -->
		<form
			class="mb-4 flex flex-col gap-3"
			onsubmit={(event) => {
				event.preventDefault();
				flow.signInWithEmail(email);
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
				onclick={() => flow.signInWithProvider('google')}
			>
				<GoogleIcon class="h-5 w-5" />
				<span>Continue with Google</span>
			</Button>
			<Button
				variant="outline"
				class="w-full justify-center gap-3"
				onclick={() => flow.signInWithProvider('facebook')}
			>
				<FacebookIcon class="h-5 w-5" />
				<span>Continue with Facebook</span>
			</Button>
			<KeepSignedIn choice={flow.signInChoice} kind="hosted" />
		</div>
	{:else if $flow.guest}
		<Modal.Title
			>{$flow.combinedChooseAndSignIn ? 'Sign In' : 'Connect'}</Modal.Title
		>
		<!-- with no wallet, what follows draws its own divider -->
		<GuestEntry
			{flow}
			divider={$flow.walletEntry === 'none' ? undefined : 'or use a wallet'}
		/>
	{/if}

	<!-- Wallet entry point -->
	{#if $flow.walletEntry === 'single'}
		<!-- Exactly one wallet: a single button that connects to it directly. -->
		<Button
			variant="outline"
			class="w-full justify-center gap-3"
			onclick={() => flow.connectWallet($flow.connection.wallets[0].info.name)}
		>
			<div class="h-5 w-5 shrink-0 overflow-hidden rounded-full">
				<img
					src={$flow.connection.wallets[0].info.icon}
					alt={$flow.connection.wallets[0].info.name}
					class="h-full w-full object-contain"
				/>
			</div>
			<span>Connect {$flow.connection.wallets[0].info.name}</span>
		</Button>
	{:else if $flow.walletEntry === 'collapsed'}
		<!-- Several wallets sharing the modal with other sign-in options: one
		     button that opens the wallet picker. -->
		<Button
			variant="outline"
			class="w-full justify-center gap-3"
			onclick={() => flow.openWalletPicker()}
		>
			<span>Connect a Wallet</span>
		</Button>
	{:else if $flow.walletEntry === 'list'}
		<!-- Several wallets and nothing else to offer (wallet-only auth): show
		     the list directly, no intermediate button. -->
		{#if !$flow.guest}
			<Modal.Title>
				{$flow.connection.wallets.length} wallets available, choose one
			</Modal.Title>
		{/if}
		<div
			class="flex max-h-[50vh] flex-col gap-2 overflow-y-auto rounded-md border border-input bg-muted/50 p-2"
		>
			{#each $flow.connection.wallets as wallet}
				<button
					class="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground"
					onclick={() => flow.connectWallet(wallet.info.name)}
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
		<NoWalletFlow
			secondary={$flow.hasOtherSignInOptions || !!$flow.guest}
			website={flow.website}
		/>
	{/if}

	<!-- The dialog's ONE Cancel, the no-wallet layout's included: NoWalletFlow
	     draws none of its own (it once did, beside this one). `cancel`, not
	     `dismiss`: a Cancel BUTTON is a deliberate act; only clicking away is
	     second-guessed. -->
	{#if !$flow.hasOtherSignInOptions}
		<Button
			data-dismiss
			variant="outline"
			class="mt-3 w-full"
			onclick={() => flow.cancel()}
		>
			Cancel
		</Button>
	{/if}

	{#if $flow.dev && $flow.hasOtherSignInOptions}
		<!-- Dev option -->
		<Button
			variant="ghost"
			class="mt-2 w-full text-xs text-muted-foreground"
			onclick={() => flow.devSignIn()}
		>
			Dev Mode
		</Button>
	{/if}

	<EscapeHatch {flow} />
</Modal.Root>
