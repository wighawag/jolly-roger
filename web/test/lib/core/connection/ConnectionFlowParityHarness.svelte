<script lang="ts">
	import {untrack} from 'svelte';
	import type {Writable} from 'svelte/store';
	import ConnectionFlow from '#lib/core/connection/ConnectionFlow.svelte';
	import type {ConnectionFlowViews} from '#lib/core/connection/connection-flow-state.js';
	import {setAppContext} from '#lib';
	import {createNavigationService} from '#lib/core/navigation/service.js';
	import {createOverlayRegistry} from '#lib/core/ui/overlay/registry.js';

	// The connect flow over a scripted connection, for the parity record in
	// connection-flow-parity.svelte.test.ts. Only what the flow reads is faked;
	// the layer is normally supplied by +layout.svelte. Every action the flow
	// calls is recorded in `calls`, and `requestSignature` resolves only when the
	// test says so, so the in-flight states can be looked at. `views` is the
	// app's views, for connection-flow-views.svelte.test.ts.
	let {
		state,
		inFlight,
		targetStep = 'SignedIn',
		walletOnly = false,
		calls,
		signature,
		views,
	}: {
		state: Writable<Record<string, unknown>>;
		inFlight?: any;
		targetStep?: string;
		walletOnly?: boolean;
		calls: unknown[][];
		signature: {promise: Promise<void>};
		views?: ConnectionFlowViews;
	} = $props();

	const overlays = createOverlayRegistry(createNavigationService());
	setAppContext(() => ({overlays}) as any);

	const record =
		(name: string, result?: () => unknown) =>
		(...args: unknown[]) => {
			calls.push([name, ...args]);
			return result?.();
		};

	const connection = untrack(() => ({
		subscribe: state.subscribe,
		targetStep,
		walletOnly,
		chainId: '31337',
		chainInfo: {name: 'Test Chain'},
		cancel: record('cancel'),
		back: record('back'),
		connect: record('connect', () => Promise.resolve()),
		connectToAddress: record('connectToAddress'),
		requestSignature: record('requestSignature', () => signature.promise),
		clearError: record('clearError'),
		acknowledgeAddressUnavailable: record('acknowledgeAddressUnavailable'),
		unlock: record('unlock'),
		switchWalletChain: record('switchWalletChain'),
		isTargetStepReached: (value: {step: string}) =>
			targetStep === 'SignedIn'
				? value.step === 'SignedIn'
				: value.step === 'WalletConnected' || value.step === 'SignedIn',
	})) as any;
</script>

<div data-layer="system" id="--layer-system"></div>

<ConnectionFlow {connection} {inFlight} {views} />
