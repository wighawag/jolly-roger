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

<!-- Account choice (multi-account wallet). Two presentations:
     - sign-in target: a combined "choose + confirm sign in" modal, so picking
       an account and confirming it are ONE step instead of two back-to-back
       modals. Rows select (highlight); the Sign In button adopts the selected
       account and requests the signature in a single action.
     - wallet-only target: the plain picker, where clicking a row IS the final
       action (no signature follows). -->
<Modal.Root
	layer="system"
	openWhen={open}
	onCancel={$flow.dismissable ? () => flow.dismiss() : undefined}
	onClose={$flow.escapable ? () => flow.askStopWaiting() : undefined}
>
	{#if $flow.connection.step == 'ChooseWalletAccount'}
		<!-- ASSERT ChooseWalletAccount -->
		{#if $flow.combinedChooseAndSignIn}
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
					{#each $flow.connection.wallet.accounts as account}
						<button
							class="flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground {$flow.selectedAccount ===
							account
								? 'border-primary bg-accent/50'
								: 'border-transparent'}"
							disabled={$flow.signingInFromChooser}
							onclick={() => flow.chooseAccount(account)}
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

				<KeepSignedIn choice={flow.signInChoice} kind="wallet" />

				<Modal.Footer>
					<!-- ONE WAY OUT AT A TIME: see EscapeHatch.svelte. -->
					{#if !$flow.escapable}
						<Button
							data-dismiss
							variant="outline"
							disabled={$flow.signingInFromChooser}
							onclick={() => flow.cancel()}
						>
							Cancel
						</Button>
					{/if}
					<Button
						disabled={!$flow.selectedAccount || $flow.signingInFromChooser}
						onclick={() => flow.chooseAndSignIn()}
					>
						{$flow.signingInFromChooser ? 'Signing in...' : 'Sign In'}
					</Button>
				</Modal.Footer>
			</div>
		{:else}
			<Modal.Title>
				{$flow.connection.wallet.accounts.length} account{$flow.connection
					.wallet.accounts.length > 1
					? 's'
					: ''} available, choose one
			</Modal.Title>
			<div class="flex flex-col gap-3 py-2">
				<div
					class="flex max-h-[50vh] flex-col gap-2 overflow-y-auto rounded-md border border-input bg-muted/50 p-2"
				>
					{#each $flow.connection.wallet.accounts as account}
						<button
							class="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground"
							onclick={() => flow.connectToAddress(account)}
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

				{#if !$flow.escapable}
					<Button
						data-dismiss
						variant="outline"
						class="w-full"
						onclick={() => flow.cancel()}
					>
						Cancel
					</Button>
				{/if}
			</div>
		{/if}
	{/if}

	<EscapeHatch {flow} />
</Modal.Root>
