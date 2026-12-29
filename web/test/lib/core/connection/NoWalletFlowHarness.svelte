<script lang="ts">
	import {writable} from 'svelte/store';
	import ConnectionFlow from '#lib/core/connection/ConnectionFlow.svelte';
	import {setAppContext} from '#lib';
	import {createNavigationService} from '#lib/core/navigation/service.js';
	import {createOverlayRegistry} from '#lib/core/ui/overlay/registry.js';

	// The connect flow resting on the wallet list with no wallet in it, for an
	// app that only connects a wallet (main's target): the "No Wallet Detected"
	// dialog. Only what the flow reads is faked; the layer is normally supplied
	// by +layout.svelte.
	let {onCancel, website}: {onCancel: () => void; website?: string} = $props();

	const overlays = createOverlayRegistry(createNavigationService());
	setAppContext(() => ({overlays}) as any);

	const state = writable({
		step: 'WalletToChoose',
		wallets: [],
		error: undefined,
		addressUnavailable: undefined,
	});
	const connection = {
		subscribe: state.subscribe,
		targetStep: 'WalletConnected',
		walletOnly: true,
		cancel: () => onCancel(),
		connect: () => {},
		isTargetStepReached: () => false,
	} as any;
</script>

<div data-layer="system" id="--layer-system"></div>

<ConnectionFlow {connection} {website} />
