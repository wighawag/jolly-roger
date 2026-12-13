<script lang="ts">
	import * as Dialog from '#ui/dialog/index.js';
	import {MODAL_LAYER, SYSTEM_LAYER} from '../layers.js';
	import {type Snippet} from 'svelte';

	interface Props {
		/**
		 * Whether this overlay is OPEN. Prefer not to fold "is my data ready" into
		 * it: a modal that only mounts once its data arrives shows nothing at all
		 * in the meantime, where it should show itself with a loading body.
		 *
		 * It does not affect stacking; `layer` and declaration order do. See app.css.
		 */
		openWhen: boolean;
		/**
		 * WHICH LAYER THIS MODAL LIVES IN, and therefore what it can cover.
		 *
		 * REQUIRED, AND DELIBERATELY WITHOUT A DEFAULT. This is the same argument the
		 * note on `Dialog.Content` below makes about the portal target, and it was
		 * learned the same way, twice: with two layers to choose between, a default is
		 * silently right for one of them and wrong for the other, and the wrong one
		 * does not look like a missing prop. It looks like a timing bug.
		 *
		 * What it cost: `TopUpModal` is opened FROM the insufficient-funds modal,
		 * which is `'system'`. It named no layer, so it took `'modal'`, one rank
		 * BELOW - and a layer is a stacking context, so it rendered underneath the
		 * dialog whose button had just opened it, with no declaration order able to
		 * reach across. Its own comment said it opened over that modal; the file that
		 * declared it said the ordering was what put it on top; both were wrong, and
		 * the prop that decided it was the one nobody had written. `ConfirmationModal`
		 * had the same hole for the same reason.
		 *
		 * So the answer to "must a modal opened from another modal state its layer" is
		 * that EVERY modal states it, precisely because the one that has to is the one
		 * that looks like it does not need to. The cost is a word at each view
		 * overlay; the alternative stayed invisible in review for as long as it
		 * existed.
		 *
		 * The two values are ADR-0004's two kinds of overlay, and the distinction is
		 * the one that predicts stacking:
		 *
		 * - `'modal'` is a VIEW overlay: the app asking something, or showing
		 *   something, because the user just acted.
		 * - `'system'` is a SYSTEM overlay: visibility derived from domain state
		 *   (`$connection.step`, `$balanceCheck.step`, `$errorDetails`). It is a live
		 *   question about something already in flight, so it must be able to cover
		 *   whatever raised it.
		 *
		 * THIS IS NOT A TIE-BREAK BETWEEN PEERS, which is what declaration order is
		 * for. It is a guarantee across the layout/page boundary, and it exists
		 * because declaration order CANNOT provide one: a page's modals unmount and
		 * remount on every navigation, taking a fresh slot at the end of the layer,
		 * while `AcrossPages` keeps the slot it took when the app started. So the
		 * same two modals stacked one way on a cold load and the other way after a
		 * single navigation. See modal-remount.svelte.test.ts, which pins exactly
		 * that, and the layer block in app.css.
		 *
		 * IT IS NOT A TIE-BREAK IN THE OTHER DIRECTION EITHER: declaration order
		 * cannot override a layer. A `'modal'` dialog declared AFTER a `'system'` one
		 * still paints below it. See modal-layer-stacking.svelte.test.ts, which pins
		 * that, because assuming otherwise is what made the bug above survive review.
		 */
		layer: 'modal' | 'system';
		/**
		 * The dialog can be dismissed, and this is what dismissing it does: core
		 * draws its close X for it, and Escape and a click outside call it too.
		 *
		 * Setting it (or `onClose`) also marks the content `data-dismissable`, the
		 * seam an app's own dialog frame reads to decide whether to draw ITS way out
		 * (an X) rather than leave the dialog's buttons to provide one. See
		 * `onClose` and the note on `data-dismiss` in ../button/button.svelte.
		 */
		onCancel?: () => void;
		/**
		 * The dialog counts as closable for an app's frame, WITHOUT core drawing a
		 * close X or accepting Escape and click-outside for it.
		 *
		 * The case it exists for is the escape hatch: while a request is
		 * `$flow.escapable`, every connection-flow dialog offering the hatch
		 * passes `flow.askStopWaiting()` here. A dialog has ONE WAY OUT AT A TIME
		 * (its Cancel or dismiss, or the hatch while a request holds the user, see
		 * core/connection/flow/EscapeHatch.svelte), and a frame's X does exactly
		 * that one.
		 * Core offers that way out as its own "Stop waiting" button (EscapeHatch),
		 * deliberately unlike a Cancel or a close X, because the app cannot cancel
		 * the request the wallet already has. A designed frame whose dialogs all
		 * leave by an X (conquest's popup panel) draws that X instead, and this is
		 * what it calls.
		 *
		 * It sets `data-dismissable` on the content, like `onCancel`, and it is
		 * called ONLY when a close control INSIDE the content asks the dialog to
		 * close (a `Dialog.Close`, which is what an app frame's X is). Escape and a
		 * click outside stay ignored, and the dialog stays open, as long as
		 * `openWhen` says so, whatever `onClose` does: the stop-waiting question
		 * opens OVER it, and answering "keep waiting" must find it still there.
		 * When both are set, `onCancel` wins.
		 */
		onClose?: () => void;
		children?: Snippet;
		elementToFocus?: HTMLElement | null;
		/**
		 * Focus the dialog itself on opening, rather than its first field.
		 *
		 * Without this the dialog library focuses the first focusable element, and
		 * a focused field brings a phone's keyboard up over whatever is below it.
		 * A dialog that offers more than that field sets this.
		 */
		focusDialog?: boolean;
		/**
		 * Where focus goes once the dialog has closed, in place of restoring it to
		 * whatever opened the dialog.
		 *
		 * Focus is restored after the exit animation, so a caller that closes the
		 * dialog and then focuses something itself loses a race it cannot see. This
		 * runs at the same moment the restore would have, which is the only moment
		 * that reliably wins.
		 */
		focusOnClose?: (() => void) | null;
	}

	let {
		openWhen,
		layer,
		onCancel,
		onClose,
		children,
		elementToFocus,
		focusDialog,
		focusOnClose,
		...restProps
	}: Props = $props();

	const portalTarget = $derived(
		layer === 'system' ? SYSTEM_LAYER : MODAL_LAYER,
	);

	let content: HTMLElement | null = $state(null);
	let focusedElementWhenOpened: HTMLElement | null = null;
	function onOpenAutoFocus(e: Event) {
		focusedElementWhenOpened = document.querySelector(':focus-visible');
		if (elementToFocus) {
			elementToFocus.focus();
			e.preventDefault();
		} else if (focusDialog && content) {
			content.focus();
			e.preventDefault();
		}
	}
	function onCloseAutoFocus(e: Event) {
		e.preventDefault();
		if (focusOnClose) {
			focusOnClose();
			return;
		}
		focusedElementWhenOpened?.focus();
	}

	function onInteractOutside(e: Event) {
		e.preventDefault();
		onCancel?.();
	}
	function onEscapeKeydown(e: Event) {
		e.preventDefault();
		onCancel?.();
	}

	// Whether a close control has closed the dialog under an unchanged
	// `openWhen`. This is what passing `open={openWhen}` did on its own (the
	// dialog library writes its `open` locally, which holds until the prop
	// changes), kept as is for `onCancel`. A dialog without `onCancel` never takes
	// it: it stays open for as long as `openWhen` says so (with `onClose`, the
	// close control calls it; with neither, it does nothing).
	let closedLocally = $state(false);
	$effect.pre(() => {
		// a new value of the prop drops the local close, as before
		void openWhen;
		closedLocally = false;
	});
	const dismissable = $derived(!!(onCancel || onClose));
</script>

<Dialog.Root
	bind:open={
		() => openWhen && !closedLocally,
		(open) => {
			if (open) return;
			if (onCancel) {
				closedLocally = true;
				onCancel();
			} else {
				onClose?.();
			}
		}
	}
	{...restProps}
>
	<!--
		Every modal in the app comes through this component and lands in ONE OF TWO
		LAYERS (see lib/core/ui/layers.ts for the list and the scale in app.css for
		the order): the modal layer for view overlays, and the system layer, one rank
		above it, for the ones whose visibility is derived from domain state. A layer
		is a stacking context, so it is what puts modals above the drawer, the toasts
		and the notification overlay; the z-50 shadcn puts on the content below only
		ranks modals against each other WITHIN one layer, by the order they are
		declared in context/AcrossPages.svelte.

		THE TARGET IS PASSED EXPLICITLY, where this once relied on Dialog.Content's
		own default (see shadcn/ui/dialog/dialog-content.svelte). With two layers to
		choose between, a default would silently be right for one of them and wrong
		for the other. It has to be set on Content, which
		supplies its own portal: a bare `<Dialog.Portal to="..." />` sibling, which is
		what once stood here, has no children and so does nothing at all, leaving the
		layer div empty and every modal portalled to document.body. The drawer had the
		identical bug, and there it was visible: it covered every modal, so connecting
		from inside the drawer opened the wallet picker underneath it.
	-->
	<Dialog.Content
		bind:ref={content}
		portalProps={{to: portalTarget}}
		interactOutsideBehavior={onCancel ? 'close' : 'ignore'}
		{onInteractOutside}
		escapeKeydownBehavior={onCancel ? 'close' : 'ignore'}
		{onEscapeKeydown}
		{onOpenAutoFocus}
		{onCloseAutoFocus}
		showCloseButton={!!onCancel}
		data-dismissable={dismissable || undefined}
	>
		{@render children?.()}
	</Dialog.Content>
</Dialog.Root>
