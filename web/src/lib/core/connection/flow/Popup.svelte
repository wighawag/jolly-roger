<script lang="ts">
	import {Button} from '#lib/core/ui/button/index.js';
	import BasicModal from '../../ui/modal/basic-modal.svelte';
	import EscapeHatch from './EscapeHatch.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

<BasicModal layer="system" title="Please wait..." openWhen={open}>
	{#if $flow.connection.step === 'PopupLaunched'}
		<!-- ASSERT PopupLaunched -->
		{#if $flow.connection.popupClosed}
			<p>Popup seems to be closed without giving response.</p>
			<Button class="btn btn-primary" onclick={() => flow.cancel()}
				>abort</Button
			>
		{:else}
			<p>please follow instruction...</p>
			<EscapeHatch {flow} />
		{/if}
	{/if}
</BasicModal>
