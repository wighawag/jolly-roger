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
	//
	// ONE WAY OUT AT A TIME. While this shows, it IS the dialog's way out: a
	// dialog that also has a Cancel hides it meanwhile (`{#if !$flow.escapable}`),
	// because that Cancel is `connection.cancel()`, the exit that loses the
	// transaction in flight, and two exits side by side, one of them a trap, is
	// the choice this hatch exists to remove. The Cancel comes back once nothing
	// is outstanding: at once after stopping, for what only the app was waiting
	// on; for a transaction the wallet still holds, when the wallet answers,
	// since cancelling before that is exactly the exit that loses it.
	//
	// `data-dismiss` says so to an app's dialog frame, and every dialog showing
	// this also passes `flow.askStopWaiting()` as its `onClose` while escapable,
	// so a frame that draws every way out as an X draws one here, which asks the
	// same question, and hides this button (see `onClose` in
	// core/ui/modal/modal.svelte). Core keeps this button as it is and draws no
	// X: stopping the wait is not a cancel, and should not look like one.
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
