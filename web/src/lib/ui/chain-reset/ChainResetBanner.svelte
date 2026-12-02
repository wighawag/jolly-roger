<script lang="ts">
	import {getAppContext} from '#lib';
	import Button from '#lib/shadcn/ui/button/button.svelte';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';

	// Shown only while the store says so: a local dev chain reset under the same
	// id, a wallet that prompts, not yet acknowledged. See
	// core/connection/chain-reset.
	const {chainReset} = getAppContext();
</script>

{#if $chainReset.show}
	<div
		data-testid="chain-reset-banner"
		class="flex w-full items-center justify-between gap-3 border-b border-amber-900 bg-amber-950 px-4 py-2"
	>
		<div class="flex items-center gap-2">
			<RotateCcwIcon class="h-4 w-4 shrink-0 text-amber-400" />
			<span class="text-sm text-amber-400">
				This dev chain was reset (new genesis on chain {$chainReset.chainId}).
				If your wallet sent transactions here before, clear its activity data
				first (MetaMask: Settings, Advanced, Clear activity tab data), or they
				will not mine.
			</span>
		</div>
		<Button
			variant="outline"
			size="sm"
			class="shrink-0 border-amber-700 text-amber-400 hover:bg-amber-900"
			onclick={() => chainReset.acknowledge()}
		>
			Got it
		</Button>
	</div>
{/if}
