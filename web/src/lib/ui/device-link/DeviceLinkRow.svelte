<script lang="ts">
	// The account menu's line, which opens the window: for a player who was given
	// their account, unless the app opens it from a place of its own.
	import {getAppContext} from '#lib';
	import {deviceLinkDeclaration} from '#lib/context/device-link.js';
	import {openInstead} from '#lib/core/ui/overlay/index.js';
	import {Button} from '#lib/shadcn/ui/button/index.js';
	import {deviceLinkPrompt} from './overlays.js';
	import {DEVICE_LINK_WORDS} from './words.js';

	let {
		menu,
	}: {
		/** the menu it is a line of, which the window takes the place of */
		menu: {close(): void};
	} = $props();

	const {deviceLink, overlays, navigation} = getAppContext();
	const declared = deviceLinkDeclaration();
	const panel = overlays.use(deviceLinkPrompt);
</script>

{#if $deviceLink?.mine && declared?.menu !== false}
	<Button
		class="h-auto min-h-9 w-full whitespace-normal"
		variant="outline"
		data-testid="device-link-open"
		onclick={() => openInstead(navigation, menu, panel)}
		>{declared?.words?.menu ?? DEVICE_LINK_WORDS.menu}</Button
	>
{/if}
