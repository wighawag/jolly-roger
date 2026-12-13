<script lang="ts">
	import {Button} from '#lib/core/ui/button/index.js';
	import BasicModal from '../../ui/modal/basic-modal.svelte';
	import EscapeHatch from './EscapeHatch.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();

	const popupClosed = $derived(
		$flow.connection.step === 'PopupLaunched' && $flow.connection.popupClosed,
	);
</script>

<!-- Closable for an app's frame only while it offers the escape hatch: once
     the popup is closed the way out is "abort", and nothing is waited on. -->
<BasicModal
	layer="system"
	title="Please wait..."
	openWhen={open}
	onClose={$flow.escapable && !popupClosed
		? () => flow.askStopWaiting()
		: undefined}
>
	{#if $flow.connection.step === 'PopupLaunched'}
		<!-- ASSERT PopupLaunched -->
		{#if $flow.connection.popupClosed}
			<p>Popup seems to be closed without giving response.</p>
			<Button data-dismiss class="btn btn-primary" onclick={() => flow.cancel()}
				>abort</Button
			>
		{:else}
			<p>please follow instruction...</p>
			<EscapeHatch {flow} />
		{/if}
	{/if}
</BasicModal>
