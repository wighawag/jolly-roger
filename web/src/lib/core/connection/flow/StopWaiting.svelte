<script lang="ts">
	import BasicModal from '../../ui/modal/basic-modal.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

<!-- The escape hatch itself. Deliberately NOT a Cancel button: the app cannot
     take back a request the wallet already has, and a control that implies it
     can is worse than no control at all. Every word comes from
     wallet-activity.ts's escapeHatchCopy. -->
<BasicModal
	layer="system"
	openWhen={open}
	title={$flow.escapeCopy.title}
	onCancel={() => flow.keepWaiting()}
	cancel={{label: $flow.escapeCopy.dismiss, onclick: () => flow.keepWaiting()}}
	confirm={{
		label: $flow.escapeCopy.confirm,
		onclick: () => void flow.stopWaiting(),
	}}
>
	<p class="text-sm text-muted-foreground">{$flow.escapeCopy.body}</p>
</BasicModal>
