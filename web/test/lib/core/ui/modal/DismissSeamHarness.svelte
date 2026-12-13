<script lang="ts">
	import * as Modal from '#lib/core/ui/modal/index.js';
	import * as Dialog from '#ui/dialog/index.js';

	// One modal, closable or not by its props, with a close control INSIDE its
	// content: what an app's dialog frame draws as its own X.
	let {
		openWhen = true,
		onCancel,
		onClose,
	}: {
		openWhen?: boolean;
		onCancel?: () => void;
		onClose?: () => void;
	} = $props();
</script>

<div data-layer="modal" id="--layer-modals"></div>

<Modal.Root layer="modal" {openWhen} {onCancel} {onClose}>
	<Modal.Title>Seam</Modal.Title>
	<Dialog.Close data-testid="frame-x">frame X</Dialog.Close>
</Modal.Root>
