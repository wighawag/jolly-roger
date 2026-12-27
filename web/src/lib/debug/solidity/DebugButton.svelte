<script lang="ts">
	import {getAppContext} from '#lib';
	import {Button} from '#lib/core/ui/button/index.js';
	import BugIcon from '@lucide/svelte/icons/bug';
	import {debug, subjectOf} from './index';

	interface Props {
		/** A transaction that failed. */
		transaction?: `0x${string}`;
		/** An error, or the address of the contract that refused a call. */
		refusedIn?: string;
		size?: 'default' | 'sm';
	}

	let {transaction, refusedIn, size = 'default'}: Props = $props();

	const context = getAppContext();

	let subject = $derived(subjectOf({transaction, refusedIn}));
</script>

{#if subject}
	{@const failed = subject}
	<Button variant="outline" {size} onclick={() => debug(context, failed)}>
		<BugIcon class="mr-2 h-4 w-4" /> Debug
	</Button>
{/if}
