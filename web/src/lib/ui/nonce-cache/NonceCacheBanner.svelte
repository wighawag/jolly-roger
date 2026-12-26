<script lang="ts">
	import {getAppContext} from '#lib';
	import Button from '#lib/shadcn/ui/button/button.svelte';
	import AlertTriangleIcon from '@lucide/svelte/icons/triangle-alert';

	const {nonceCache} = getAppContext();

	// Only the two actionable states surface a banner. `undefined` (unknown) and
	// `false` (healthy) render nothing. The store is a no-op off a local dev
	// chain or without a node to compare with (`resolveNonceNodes`), so this
	// component is inert on a public network.
	let show = $derived(
		$nonceCache.status === 'cache' ||
			$nonceCache.status === 'block-out-of-range',
	);
</script>

{#if show}
	<div
		data-testid="nonce-cache-banner"
		class="flex w-full items-center justify-between gap-3 border-b border-red-900 bg-red-950 px-4 py-2"
	>
		<div class="flex items-center gap-2">
			<AlertTriangleIcon class="h-4 w-4 shrink-0 text-red-400" />
			<span class="text-sm text-red-400">
				{#if $nonceCache.status === 'cache'}
					Your wallet has a cached nonce for this network{#if $nonceCache.walletNonce !== undefined && $nonceCache.nodeNonce !== undefined}{' '}(wallet
						{$nonceCache.walletNonce} &gt; node {$nonceCache.nodeNonce}){/if}.
					Transactions will stay pending and never mine. Reset / clear this
					account's activity data in your wallet (MetaMask: Settings, Advanced,
					Clear activity tab data). The node was likely restarted.
				{:else}
					Your wallet cached a block height beyond this node (the node was
					likely restarted). Reset / clear this account's activity data in your
					wallet (MetaMask: Settings, Advanced, Clear activity tab data).
				{/if}
			</span>
		</div>
		<Button
			variant="outline"
			size="sm"
			class="shrink-0 border-red-700 text-red-400 hover:bg-red-900"
			onclick={() => nonceCache.recheck()}
		>
			Re-check
		</Button>
	</div>
{/if}
