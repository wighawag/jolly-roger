<script lang="ts">
	import {Button} from '#lib/core/ui/button/index.js';
	import BasicModal from '../../ui/modal/basic-modal.svelte';
	import {createCopyToClipboard} from '../../ui/clipboard/copy-to-clipboard.js';
	import EscapeHatch from './EscapeHatch.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();

	const popupClosed = $derived(
		$flow.connection.step === 'PopupLaunched' && $flow.connection.popupClosed,
	);
	// Set in a packaged app, where the sign-in is a page of the user's own
	// browser. That page cannot be seen from here, closed or not, so the way out
	// shows from the start.
	const signInUrl = $derived(
		$flow.connection.step === 'PopupLaunched'
			? $flow.connection.signInUrl
			: undefined,
	);
	const copied = createCopyToClipboard(3000);
</script>

<!-- Closable for an app's frame only while it offers the escape hatch: once
     the popup is closed the way out is "Back", and nothing is waited on. -->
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
			<p>The window was closed before you signed in.</p>
			<Button data-dismiss onclick={() => flow.backToSignInChoice()}
				>Back</Button
			>
		{:else if signInUrl}
			<p>Finish signing in in your browser, then come back here.</p>
			<Button variant="outline" onclick={() => copied.copy(signInUrl)}>
				{$copied ? 'Copied' : 'Copy the link for another browser'}
			</Button>
			<Button data-dismiss variant="ghost" onclick={() => flow.cancel()}
				>Cancel</Button
			>
		{:else}
			<p>Finish signing in in the window that just opened.</p>
			<EscapeHatch {flow} />
		{/if}
	{/if}
</BasicModal>
