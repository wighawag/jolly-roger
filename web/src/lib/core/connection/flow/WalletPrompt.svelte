<script lang="ts">
	import {Button} from '#lib/core/ui/button/index.js';
	import BasicModal from '../../ui/modal/basic-modal.svelte';
	import EscapeHatch from './EscapeHatch.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

<!-- Pending Wallet Request Modal. Whether to keep blocking the user with
     "confirm the request in your wallet", and what to say while doing it, come
     from wallet-activity, like the escape hatch's words: a pending request can
     name its `purpose` and the `account` expected to answer it. Unlock is the
     one action that can move a locked wallet: it keeps the step, the account
     and the wallet, where re-running the flow rebuilds all three. -->
<BasicModal
	layer="system"
	title={$flow.promptCopy.title}
	openWhen={open}
	onClose={$flow.escapable ? () => flow.askStopWaiting() : undefined}
>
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
			{$flow.promptCopy.body}
		</p>
		{#if $flow.unlockable}
			<Button class="w-full" onclick={() => flow.unlock()}>Unlock</Button>
		{/if}
	</div>
	<EscapeHatch {flow} />
</BasicModal>
