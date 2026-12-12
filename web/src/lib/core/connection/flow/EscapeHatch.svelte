<script lang="ts">
	import {Button} from '#lib/core/ui/button/index.js';
	import type {ConnectionFlowState} from '../connection-flow-state';

	// The escape hatch's trigger, on every modal that can be up while the user is
	// trapped. One component rather than a copy per modal, because a copy per
	// modal is how one of them ends up missing and that step becomes the trap this
	// exists to remove.
	//
	// THAT INCLUDES EVERY MODAL WHOSE `onCancel` IS `dismissable`-GATED, not only
	// the waiting ones. Those modals refuse a stray click precisely BECAUSE a
	// dispatch is outstanding, so in that state the only exits they offered were
	// their own Cancel button, which is `connection.cancel()`: the destructive one
	// this whole slice exists to keep away from a transaction in flight. The
	// honest exit has to be there too.
	//
	// It used to be there by accident: "Wallet Action Required" opened for every
	// dispatch and carried the trigger, so something on screen always had it. That
	// modal is now raised only for dispatches a human was actually asked about
	// (see wallet-activity.ts), which is right, and it means these modals can no
	// longer borrow its exit.
	// `test/lib/core/connection/escape-hatch-reachable.test.ts` keeps them in
	// step.
	let {flow}: {flow: ConnectionFlowState} = $props();
</script>

{#if $flow.escapable}
	<Button
		variant="ghost"
		class="mt-3 w-full text-xs text-muted-foreground"
		onclick={() => flow.askStopWaiting()}
	>
		{$flow.escapeCopy.trigger}
	</Button>
{/if}
