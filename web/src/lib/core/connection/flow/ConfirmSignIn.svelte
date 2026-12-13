<script lang="ts">
	import Address from '#lib/core/ui/ethereum/Address.svelte';
	import EthereumAvatar from '#lib/core/ui/ethereum/EthereumAvatar.svelte';
	import {Button} from '#lib/core/ui/button/index.js';
	import * as Modal from '#lib/core/ui/modal/index.js';
	import EscapeHatch from './EscapeHatch.svelte';
	import KeepSignedIn from '../KeepSignedIn.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

<!-- Confirm the connected account and sign in. For a single-account wallet this
     is the "confirm this account" step; for multi-account it follows the picker.
     Handles a live account swap: if the user changes their active account in
     the wallet UI, `signInAddress` reflects it and Sign In adopts it first. -->
<Modal.Root
	layer="system"
	openWhen={open}
	onCancel={$flow.dismissable ? () => flow.dismiss() : undefined}
	onClose={$flow.escapable ? () => flow.askStopWaiting() : undefined}
>
	<Modal.Title>Confirm sign in</Modal.Title>
	<Modal.Description>
		Sign a message with this account to sign in. Accepting the message gives
		this app access to the account, so only accept on websites you trust.
	</Modal.Description>

	{#if $flow.signInAddress}
		<div
			class="my-4 flex items-center gap-3 rounded-md border border-input bg-muted/50 px-3 py-2.5"
		>
			<div
				class="h-8 w-8 shrink-0 overflow-hidden rounded-full *:h-full *:w-full"
			>
				<EthereumAvatar address={$flow.signInAddress} />
			</div>
			<div class="flex flex-col">
				<Address value={$flow.signInAddress} />
				{#if $flow.swappedAccount}
					<span class="text-xs text-muted-foreground">
						Using your currently selected account.
					</span>
				{/if}
			</div>
		</div>
	{/if}

	<KeepSignedIn choice={flow.signInChoice} kind="wallet" />

	<Modal.Footer>
		<!-- ONE WAY OUT AT A TIME: see EscapeHatch.svelte. -->
		{#if !$flow.escapable}
			<Button data-dismiss variant="outline" onclick={() => flow.cancel()}
				>Cancel</Button
			>
		{/if}
		<Button onclick={() => flow.signIn()}>Sign In</Button>
	</Modal.Footer>

	<EscapeHatch {flow} />
</Modal.Root>
