<script lang="ts">
	import {untrack} from 'svelte';
	import {writable} from 'svelte/store';
	import ConnectionFlow from '#lib/core/connection/ConnectionFlow.svelte';
	import {setAppContext} from '#lib';
	import {createNavigationService} from '#lib/core/navigation/service.js';
	import {createOverlayRegistry} from '#lib/core/ui/overlay/registry.js';

	// The connect flow resting on its sign-in choice, for an app that signs in
	// (email offered beside the wallets). Only what the flow reads is faked; the
	// layer is normally supplied by +layout.svelte.
	let {
		wallets,
		connect = () => {},
	}: {
		wallets: {info: {name: string; icon: string}}[];
		connect?: (mechanism: unknown) => void;
	} = $props();

	const overlays = createOverlayRegistry(createNavigationService());
	setAppContext(() => ({overlays}) as any);

	const state = writable({
		step: 'MechanismToChoose',
		// The wallets a test opens the dialog with; they do not change after.
		wallets: untrack(() => wallets),
		error: undefined,
		addressUnavailable: undefined,
	});
	const connection = {
		subscribe: state.subscribe,
		targetStep: 'SignedIn',
		walletOnly: false,
		cancel: () => {},
		connect: (mechanism: unknown) => connect(mechanism),
		isTargetStepReached: () => false,
	} as any;
</script>

<div data-layer="system" id="--layer-system"></div>

<ConnectionFlow {connection} />
