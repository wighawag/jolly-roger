<script lang="ts">
	import ConnectionFlow from '#lib/core/connection/ConnectionFlow.svelte';
	import {quietViews} from '#lib/core/auto-account/index.js';
	import {setAppContext} from '#lib';
	import type {Context} from '#lib/context/types.js';

	// The connect flow over the app's own context, as AcrossPages.svelte mounts
	// it. The layer is normally supplied by +layout.svelte.
	let {app}: {app: Context} = $props();
	setAppContext(() => app);
</script>

<div data-layer="system" id="--layer-system"></div>

<ConnectionFlow
	connection={app.connection}
	name="connection"
	inFlight={app.inFlight}
	website="http://localhost"
	guest={app.autoAccount?.guest}
	views={quietViews({}, app.autoAccount)}
/>
