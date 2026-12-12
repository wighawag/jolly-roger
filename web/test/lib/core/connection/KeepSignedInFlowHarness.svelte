<script lang="ts">
	import {untrack} from 'svelte';
	import type {Writable} from 'svelte/store';
	import ConnectionFlow from '#lib/core/connection/ConnectionFlow.svelte';
	import {createSignInChoice} from '#lib/core/connection/sign-in-choice.js';
	import {setAppContext} from '#lib';
	import {createNavigationService} from '#lib/core/navigation/service.js';
	import {createOverlayRegistry} from '#lib/core/ui/overlay/registry.js';

	// The connect flow with a sign-in choice, for keep-signed-in-flow.svelte.test.ts.
	// Only what the flow reads is faked; the layer is normally supplied by
	// +layout.svelte.
	let {
		state,
		calls,
	}: {state: Writable<Record<string, unknown>>; calls: unknown[][]} = $props();

	const overlays = createOverlayRegistry(createNavigationService());
	setAppContext(() => ({overlays}) as any);

	const signInChoice = createSignInChoice(undefined);
	const connection = untrack(() => ({
		subscribe: state.subscribe,
		targetStep: 'SignedIn',
		walletOnly: false,
		cancel: () => {},
		connect: (mechanism: unknown) => {
			calls.push(['connect', mechanism]);
			return Promise.resolve();
		},
		isTargetStepReached: () => false,
	})) as any;
</script>

<div data-layer="system" id="--layer-system"></div>

<ConnectionFlow {connection} {signInChoice} />
