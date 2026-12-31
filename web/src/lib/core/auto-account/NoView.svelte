<script lang="ts">
	import type {ConnectionFlowState} from '#lib/core/connection/connection-flow-state.js';

	// A step of connecting that has nobody to speak to: see ./views.ts.
	let {}: {flow: ConnectionFlowState; open: boolean} = $props();
</script>
