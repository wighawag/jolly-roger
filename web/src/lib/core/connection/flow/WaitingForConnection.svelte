<script lang="ts">
	import * as Modal from '#lib/core/ui/modal/index.js';
	import EscapeHatch from './EscapeHatch.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

<Modal.Root
	layer="system"
	openWhen={open}
	onClose={$flow.escapable ? () => flow.askStopWaiting() : undefined}
>
	<Modal.Title>Waiting for Wallet Connection...</Modal.Title>
	Please Accept Connection Request...
	<EscapeHatch {flow} />
</Modal.Root>
