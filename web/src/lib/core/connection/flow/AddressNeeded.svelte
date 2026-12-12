<script lang="ts">
	import BasicModal from '../../ui/modal/basic-modal.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

<!-- THE WALLET IS ON THE WRONG ACCOUNT, and this is an instruction, not a
     failure. Two ways out and the user is owed both: switch account in the
     wallet, which the library notices so the pending request carries on with
     nothing to press here, or dismiss, which the library settles as a
     cancellation. Rendered at any step, because the request that raised it can
     come from a connected app (replacing a stuck transaction) rather than from
     the connection flow. See ../address-unavailable for the wording and for
     why `available` is not a picker. -->
<BasicModal
	layer="system"
	title={$flow.addressNeeded?.title ?? 'Switch account'}
	openWhen={open}
	cancel={{
		label: 'Dismiss',
		onclick: () => flow.acknowledgeAddressUnavailable(),
	}}
>
	<p class="text-sm wrap-anywhere text-muted-foreground">
		{$flow.addressNeeded?.message}
	</p>
	{#if $flow.addressNeeded?.detail}
		<p class="mt-2 text-xs wrap-anywhere text-muted-foreground">
			{$flow.addressNeeded.detail}
		</p>
	{/if}
</BasicModal>
