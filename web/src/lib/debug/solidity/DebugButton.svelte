<script lang="ts">
	import {getAppContext} from '#lib';
	import {Button} from '#lib/core/ui/button/index.js';
	import BugIcon from '@lucide/svelte/icons/bug';
	import {debug, subjectOf, type About} from './index';

	let {size = 'default', ...about}: About & {size?: 'default' | 'sm'} =
		$props();

	const context = getAppContext();

	let subject = $derived(subjectOf(context, about));
</script>

{#if subject}
	{@const failed = subject}
	<Button variant="outline" {size} onclick={() => debug(context, failed)}>
		<BugIcon class="mr-2 h-4 w-4" /> Debug
	</Button>
{/if}
