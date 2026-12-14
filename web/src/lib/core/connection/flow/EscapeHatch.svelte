<script lang="ts">
	import {Button} from '#lib/core/ui/button/index.js';
	import type {ConnectionFlowState} from '../connection-flow-state';

	// The escape hatch's trigger, on every modal that can be up while the user is
	// trapped. One component rather than a copy per modal, because a copy per
	// modal is how one of them ends up missing and that step becomes the trap this
	// exists to remove.
	//
	// THAT INCLUDES EVERY MODAL WHOSE `onCancel` IS `dismissable`-GATED, not only
	// the waiting ones. Those modals refuse a stray click while a request is
	// outstanding, and their own Cancel (`connection.cancel()`) answers a
	// different question: it gives up the CONNECTION, where this gives up only
	// WAITING, leaving the account connected and the request with the wallet. Both
	// are offered side by side, and neither loses a transaction: one the wallet
	// sends after a Cancel is filed into the data of the account that sent it
	// (`account/AccountData.ts`), and once the user stops waiting the request no
	// longer holds the dialog (`escapable` counts only the requests they have not
	// given up on, see wallet-activity.ts).
	//
	// It used to be there by accident: "Wallet Action Required" opened for every
	// dispatch and carried the trigger, so something on screen always had it. That
	// modal is now raised only for dispatches a human was actually asked about
	// (see wallet-activity.ts), which is right, and it means these modals can no
	// longer borrow its exit.
	// `test/lib/core/connection/escape-hatch-reachable.test.ts` keeps them in
	// step.
	//
	// `data-dismiss`: this is a way out of the dialog while it shows. Every modal
	// offering it also passes `flow.askStopWaiting()` as its `onClose` while
	// escapable, so an app frame that draws its way out as an X draws one here,
	// which asks the same question (see `onClose` in core/ui/modal/modal.svelte).
	// Core keeps this button as it is, and draws no X: stopping the wait is not a
	// cancel, and should not look like one.
	let {flow}: {flow: ConnectionFlowState} = $props();
</script>

{#if $flow.escapable}
	<Button
		data-dismiss
		variant="ghost"
		class="mt-3 w-full text-xs text-muted-foreground"
		onclick={() => flow.askStopWaiting()}
	>
		{$flow.escapeCopy.trigger}
	</Button>
{/if}
