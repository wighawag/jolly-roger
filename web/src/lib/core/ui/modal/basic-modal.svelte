<script lang="ts">
	import type {ComponentProps} from 'svelte';
	import * as Modal from './index.js';
	import {Button} from '../button/index.js';
	type ModalProps = ComponentProps<typeof Modal.Root>;

	interface Props extends Omit<ModalProps, 'title' | 'description'> {
		title: string;
		cancel?:
			| {
					label?: string;
					onclick?: () => void;
					disabled?: boolean;
			  }
			| true;
		confirm?: {
			label?: string;
			onclick: () => void;
			disabled?: boolean;
		};
	}

	let {children, title, cancel, confirm, ...rest}: Props = $props();
</script>

<Modal.Root {...rest}>
	<Modal.Title>{title}</Modal.Title>

	{@render children?.()}
	<Modal.Footer>
		<!-- Core's Button, so a kit paints these like every other action in
		     core/ (they were raw buttons with classes nothing defined, which drew
		     them as plain text). The cancel is the dialog's way out
		     (`data-dismiss`, see ../button/button.svelte). -->
		{#if cancel}
			<Button
				data-dismiss
				variant="outline"
				disabled={typeof cancel === 'object' && cancel.disabled}
				onclick={typeof cancel === 'object' && cancel.onclick
					? cancel.onclick
					: rest.onCancel}
				>{#if typeof cancel === 'object' && cancel.label}{cancel.label}{:else}Cancel{/if}</Button
			>
		{/if}
		{#if confirm}
			<Button disabled={confirm.disabled} onclick={confirm.onclick}
				>{#if confirm.label}{confirm.label}{:else}Confirm{/if}</Button
			>
		{/if}
	</Modal.Footer>
</Modal.Root>
