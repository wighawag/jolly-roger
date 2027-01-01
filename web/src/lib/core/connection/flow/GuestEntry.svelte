<script lang="ts">
	import {Button} from '#lib/core/ui/button/index.js';
	import type {ConnectionFlowState} from '../connection-flow-state';

	let {flow, divider}: {flow: ConnectionFlowState; divider?: string} = $props();
</script>

<!-- Playing as a guest, where the app offers it (`$flow.guest`). What it costs is
     said once, to somebody who has no guest here yet. -->
{#if $flow.guest}
	<div class="mb-4 flex flex-col gap-2" data-testid="guest-entry">
		<Button
			variant="outline"
			class="w-full"
			onclick={() => void flow.playAsGuest()}
		>
			{$flow.guest.known ? 'Continue as guest' : 'Play as guest'}
		</Button>
		{#if !$flow.guest.known}
			<p class="text-center text-xs text-balance text-muted-foreground">
				Kept in this browser only, and lost with its data.
			</p>
		{/if}
		{#if divider}
			<div class="mt-2 flex items-center gap-2">
				<div class="h-px flex-1 bg-border"></div>
				<span class="text-xs text-muted-foreground uppercase">{divider}</span>
				<div class="h-px flex-1 bg-border"></div>
			</div>
		{/if}
	</div>
{/if}
