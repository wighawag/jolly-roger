<script lang="ts">
	import {getAppContext} from '#lib';
	import {Button} from '#lib/shadcn/ui/button/index.js';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import type {SyncRowView} from './sync-view';

	let {view}: {view: SyncRowView} = $props();

	// What the row says lives in ./sync-view.ts; this only flips the switch.
	const {accountDataSync} = getAppContext();
</script>

{#if view.visible}
	<div
		class="flex flex-col gap-2 rounded-md bg-muted/50 px-3 py-2"
		data-testid="account-sync-row"
		data-on={view.on}
	>
		<div class="flex items-center justify-between">
			<span class="flex items-center gap-1 text-sm text-muted-foreground">
				<RefreshCwIcon class="h-3.5 w-3.5" />
				Sync across devices
			</span>
			<span class="text-sm">{view.on ? 'On' : 'Off'}</span>
		</div>

		<p class="text-xs text-muted-foreground">{view.status}</p>

		<Button
			size="sm"
			variant="outline"
			class="w-full"
			onclick={() =>
				view.account && accountDataSync.setEnabled(view.account, !view.on)}
			data-testid="toggle-account-sync"
		>
			{view.on ? 'Stop syncing on this device' : 'Sync this account'}
		</Button>
	</div>
{/if}
