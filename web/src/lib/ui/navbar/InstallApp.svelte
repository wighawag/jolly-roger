<script lang="ts">
	// The menu's install row (demo-fixes DF9): renders `installOffer`
	// (#lib/core/install, composed in #lib), whose every decision is the
	// store's; this only says which offer it is. Nothing when there is none.
	import {installOffer} from '#lib';
	import Button, {buttonVariants} from '#lib/shadcn/ui/button/button.svelte';
	import * as Collapsible from '#lib/shadcn/ui/collapsible/index.js';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import ShareIcon from '@lucide/svelte/icons/share';
</script>

{#if $installOffer.kind !== 'none'}
	<div
		class="mt-4 flex flex-col gap-2 border-t border-border px-4 pt-4"
		data-testid="install-app"
		data-kind={$installOffer.kind}
	>
		<span class="text-xs tracking-wide text-muted-foreground uppercase"
			>App</span
		>
		{#if $installOffer.kind === 'prompt'}
			<Button
				variant="outline"
				data-testid="install-app-prompt"
				onclick={() => installOffer.install()}
			>
				<DownloadIcon class="h-4 w-4" /> Install the app
			</Button>
		{:else}
			<Collapsible.Root>
				<Collapsible.Trigger
					class="{buttonVariants({variant: 'outline'})} w-full"
					data-testid="install-app-home-screen"
				>
					<DownloadIcon class="h-4 w-4" /> Add to Home Screen
				</Collapsible.Trigger>
				<Collapsible.Content>
					<p
						class="px-1 pt-2 text-sm text-muted-foreground"
						data-testid="install-app-steps"
					>
						Tap Share <ShareIcon class="inline h-4 w-4 align-text-bottom" />,
						then Add to Home Screen, and open the app from your Home Screen.
					</p>
				</Collapsible.Content>
			</Collapsible.Root>
		{/if}
	</div>
{/if}
