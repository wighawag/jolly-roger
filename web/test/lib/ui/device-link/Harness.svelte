<script lang="ts">
	import type {DeviceLink} from '#lib/core/device-link/index.js';
	import {DeviceLinkRow, DeviceLinkWindow} from '#lib/ui/device-link/index.js';
	import {MODAL_LAYER, SYSTEM_LAYER} from '#lib/core/ui/layers.js';

	let {deviceLink}: {deviceLink?: DeviceLink} = $props();
</script>

<div id={MODAL_LAYER.slice(1)}></div>
<div id={SYSTEM_LAYER.slice(1)}></div>
<div data-testid="menu"><DeviceLinkRow menu={{close() {}}} /></div>
{#if deviceLink}<DeviceLinkWindow {deviceLink} />{/if}
