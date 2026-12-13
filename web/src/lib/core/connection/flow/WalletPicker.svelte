<script lang="ts">
	import {Button} from '#lib/core/ui/button/index.js';
	import * as Modal from '#lib/core/ui/modal/index.js';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

<!-- Wallet picker (multi-wallet case): opened from the chooser's "Connect a
     Wallet" button. UI-only state: the connection store stays in its choosing
     step throughout. -->
<Modal.Root
	layer="system"
	openWhen={open}
	onCancel={() => flow.closeWalletPicker()}
>
	<Modal.Title>
		{$flow.connection.wallets.length} wallet{$flow.connection.wallets.length > 1
			? 's'
			: ''} available, choose one
	</Modal.Title>
	<div class="flex flex-col gap-3 py-2">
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
		<Button
			data-dismiss
			variant="outline"
			class="w-full"
			onclick={() => flow.closeWalletPicker()}
		>
			Back
		</Button>
	</div>
</Modal.Root>
