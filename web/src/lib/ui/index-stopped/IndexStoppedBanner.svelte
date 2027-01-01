<script lang="ts">
	import {indexStopped} from '#lib/indexer/stopped.js';
	import Button from '#lib/shadcn/ui/button/button.svelte';
	import DatabaseIcon from '@lucide/svelte/icons/database';
</script>

{#if $indexStopped}
	<div
		data-testid="index-stopped-banner"
		role="status"
		class="flex w-full items-center justify-between gap-3 border-b border-amber-900 bg-amber-950 px-4 py-2"
	>
		<div class="flex items-center gap-2">
			<DatabaseIcon class="h-4 w-4 shrink-0 text-amber-400" />
			<span class="text-sm text-amber-400">
				This page no longer receives new data. Reload it to go on.
			</span>
		</div>
		<Button
			variant="outline"
			size="sm"
			class="shrink-0 border-amber-700 text-amber-400 hover:bg-amber-900"
			onclick={() => location.reload()}
		>
			Reload
		</Button>
	</div>
{/if}
