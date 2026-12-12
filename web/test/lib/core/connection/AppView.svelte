<script lang="ts">
	import type {ConnectionFlowViewProps} from '#lib/core/connection/connection-flow-state.js';

	// An app's view, for connection-flow-views.svelte.test.ts: it says which step
	// it was shown on, and offers the flow's escape hatch.
	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

{#if open}
	<div data-app-view={$flow.connection.step}>
		app view on {$flow.connection.step}
		{#if $flow.escapable}
			<button onclick={() => flow.askStopWaiting()}>app escape</button>
		{/if}
	</div>
{/if}
