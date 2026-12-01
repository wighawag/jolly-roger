<script lang="ts">
	import {page} from '$app/state';
	import AddressView from '../../components/AddressView.svelte';

	const address = $derived(page.params.address as `0x${string}`);
</script>

<AddressView {address} />
