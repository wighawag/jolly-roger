<script lang="ts">
	import BasicModal from '../../ui/modal/basic-modal.svelte';
	import EscapeHatch from './EscapeHatch.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

<BasicModal
	layer="system"
	openWhen={open}
	title="Please sign"
	onCancel={$flow.dismissable ? () => flow.dismiss() : undefined}
	onClose={$flow.escapable ? () => flow.askStopWaiting() : undefined}
>
	<p>Please accept the signature request...</p>
	<EscapeHatch {flow} />
</BasicModal>
