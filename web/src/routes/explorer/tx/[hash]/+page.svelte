<script lang="ts">
	import {page} from '$app/state';
	import TransactionView from '../../components/TransactionView.svelte';

	const txHash = $derived(page.params.hash as `0x${string}`);
</script>

<TransactionView {txHash} />
