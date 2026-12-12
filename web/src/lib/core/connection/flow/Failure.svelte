<script lang="ts">
	import BasicModal from '../../ui/modal/basic-modal.svelte';
	import type {ConnectionFlowViewProps} from '../connection-flow-state';

	let {flow, open}: ConnectionFlowViewProps = $props();
</script>

<!-- Error display: shows when a connection attempt failed and the flow fell
     back to a resting state (Idle / MechanismToChoose / WalletToChoose) with an
     error. Without this the error is set on the store but never rendered, so a
     fast rejection (e.g. werust's 4100) just flashes the waiting modal and
     silently returns to idle.

     ALSO WHERE A REFUSAL LANDS, since 0.6.0: a declined required permission or
     a blocked cross-origin request now rests here with its reason attached,
     where before it was indistinguishable from a closed popup and showed
     nothing at all. Dismiss is the only action for those, deliberately:
     neither refusal is answered by pressing the same button again. A wallet
     that did not answer in time is, so that one also offers "Try again". -->
<BasicModal
	layer="system"
	title={$flow.failure?.title ?? 'Connection Failed'}
	openWhen={open}
	cancel={{label: 'Dismiss', onclick: () => flow.clearError()}}
	confirm={$flow.failure?.retry
		? {label: 'Try again', onclick: () => flow.retry()}
		: undefined}
>
	<p class="text-sm wrap-anywhere text-muted-foreground">
		{$flow.failure?.message}
	</p>
	{#if $flow.failure?.detail}
		<!-- Addressed to whoever configured the app rather than to the person
		     reading it, so it is quieter and separate rather than folded into the
		     sentence above. -->
		<p class="mt-2 text-xs wrap-anywhere text-muted-foreground">
			{$flow.failure.detail}
		</p>
	{/if}
</BasicModal>
