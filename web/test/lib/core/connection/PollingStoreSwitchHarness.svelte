<script lang="ts">
	import type {PollingStore} from '#lib/core/connection/polling-store.js';

	// The shape of mandalas' `/wallet` page (QA F33, F34): a polling store
	// picked by a derived key, its value AND its status both read in the
	// template. Changing `key` swaps both subscriptions from inside the render.
	let {
		storeOf,
		key,
	}: {storeOf: (key: string) => PollingStore<{value: string}>; key: string} =
		$props();

	let store = $derived(storeOf(key));
	let status = $derived(store.status);
</script>

<!-- Read in `{#if}` conditions, like the page: a block's condition is where
     a state write is refused (a plain `{text}` expression tolerates it). -->
{#if $store.step === 'Loaded'}
	<p data-testid="value">{$store.value}</p>
{:else}
	<p data-testid="value">unloaded</p>
{/if}
{#if $status.loading}
	<p data-testid="status">loading</p>
{:else}
	<p data-testid="status">idle</p>
{/if}
