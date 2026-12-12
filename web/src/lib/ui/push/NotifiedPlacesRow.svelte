<script lang="ts">
	// "Where you are notified", a row of the account menu (demo-fixes DF19c):
	// renders the list of #lib/push/places.js and calls its actions. The list is
	// read when the row opens; every decision is the store's. The only state
	// here is the row's own: open or not, and "Stop all" waiting for a yes.
	import * as Collapsible from '#lib/shadcn/ui/collapsible/index.js';
	import {Button} from '#lib/shadcn/ui/button/index.js';
	import {Badge} from '#lib/shadcn/ui/badge/index.js';
	import {Spinner} from '#lib/shadcn/ui/spinner/index.js';
	import BellIcon from '@lucide/svelte/icons/bell';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import {seenAgo, type NotifiedPlaces} from '#lib/push/places.js';

	let {places, now}: {places: NotifiedPlaces; now: number} = $props();

	let open = $state(false);
	let confirmingStopAll = $state(false);
	// the list forgotten (another account signed in): the row closes with it
	$effect(() => {
		if ($places.step === 'closed') open = false;
	});
</script>

{#if $places.available}
	<Collapsible.Root
		bind:open
		onOpenChange={(isOpen) => {
			confirmingStopAll = false;
			if (isOpen) places.open();
			else places.close();
		}}
		class="rounded-md bg-muted/50 px-3 py-2"
		data-testid="notified-places"
		data-step={$places.step}
	>
		<Collapsible.Trigger
			class="flex w-full cursor-pointer items-center justify-between text-sm text-muted-foreground"
			data-testid="notified-places-toggle"
		>
			<span class="flex items-center gap-1">
				<BellIcon class="h-3.5 w-3.5" /> Where you are notified
			</span>
			<ChevronDownIcon
				class="h-4 w-4 transition-transform {open ? 'rotate-180' : ''}"
			/>
		</Collapsible.Trigger>
		<Collapsible.Content>
			<div class="mt-2 flex flex-col gap-2">
				{#if $places.step === 'loading'}
					<span class="flex items-center gap-2 text-sm text-muted-foreground"
						><Spinner class="h-4 w-4" /> Reading the list...</span
					>
				{:else if $places.step === 'failed'}
					<p
						class="text-sm text-destructive"
						data-testid="notified-places-error"
					>
						Could not read the list: {String($places.error)}
					</p>
					<Button size="sm" variant="outline" onclick={() => places.open()}
						>Try again</Button
					>
				{:else if $places.step === 'listed'}
					{#if $places.places.length === 0}
						<p
							class="text-sm text-muted-foreground"
							data-testid="notified-places-none"
						>
							You are not notified anywhere.
						</p>
					{:else}
						<ul class="flex flex-col gap-1">
							{#each $places.places as place (place.id)}
								<li
									class="flex items-center gap-2 rounded bg-background px-2 py-1.5"
									data-testid="notified-place"
									data-current={place.current ? 'true' : 'false'}
								>
									<div class="flex min-w-0 flex-1 flex-col">
										<span class="flex items-center gap-1 text-sm">
											<span class="truncate">{place.label ?? 'Unnamed'}</span>
											{#if place.current}
												<Badge variant="secondary">this one</Badge>
											{/if}
										</span>
										<span class="text-xs text-muted-foreground"
											>{seenAgo(place.lastSeen, now)}</span
										>
									</div>
									<Button
										size="sm"
										variant="ghost"
										disabled={$places.busy}
										data-testid="notified-place-remove"
										onclick={() => places.remove(place.id)}>Remove</Button
									>
								</li>
							{/each}
						</ul>
						{#if confirmingStopAll}
							<div
								class="flex items-center justify-between gap-2 text-sm"
								data-testid="notified-places-confirm"
							>
								<span>Stop all?</span>
								<span class="flex gap-2">
									<Button
										size="sm"
										variant="destructive"
										disabled={$places.busy}
										data-testid="notified-places-stop-all-yes"
										onclick={async () => {
											await places.stopAll();
											confirmingStopAll = false;
										}}>Yes</Button
									>
									<Button
										size="sm"
										variant="outline"
										onclick={() => (confirmingStopAll = false)}>No</Button
									>
								</span>
							</div>
						{:else}
							<Button
								size="sm"
								variant="outline"
								disabled={$places.busy}
								data-testid="notified-places-stop-all"
								onclick={() => (confirmingStopAll = true)}>Stop all</Button
							>
						{/if}
					{/if}
					{#if $places.busy}
						<span class="flex items-center gap-2 text-sm text-muted-foreground"
							><Spinner class="h-4 w-4" /> Removing...</span
						>
					{/if}
					{#if $places.error}
						<p
							class="text-sm text-destructive"
							data-testid="notified-places-error"
						>
							{String($places.error)}
							<button
								class="ml-2 underline"
								onclick={() => places.acknowledgeError()}>dismiss</button
							>
						</p>
					{/if}
				{/if}
			</div>
		</Collapsible.Content>
	</Collapsible.Root>
{/if}
