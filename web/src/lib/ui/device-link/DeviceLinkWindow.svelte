<script lang="ts">
	import {getAppContext} from '#lib';
	import type {DeviceLink} from '#lib/core/device-link/index.js';
	import {deviceLinkDeclaration} from '#lib/context/device-link.js';
	import {createCopyToClipboard} from '#lib/core/ui/clipboard/copy-to-clipboard.js';
	import {NO_WEBSITE} from '#lib/core/connection/page-address.js';
	import * as Modal from '#lib/core/ui/modal/index.js';
	import {Button} from '#lib/shadcn/ui/button/index.js';
	import {deviceLinkPrompt} from './overlays.js';
	import {DEVICE_LINK_WORDS} from './words.js';

	// Two windows: the player's private link with what goes with it, and what a
	// link opened here has to be asked. Everything they do is `DeviceLink`'s.
	let {deviceLink}: {deviceLink: DeviceLink} = $props();

	const declared = deviceLinkDeclaration();
	const words = {...DEVICE_LINK_WORDS, ...declared?.words};
	const Adds = declared?.adds;

	const panel = getAppContext().overlays.use(deviceLinkPrompt);
	$effect(() => panel.registerRenderer());

	const copied = createCopyToClipboard(4_000);
	/** the link itself, where the browser does not let it be copied */
	let shown = $state<string | undefined>(undefined);
	$effect(() => {
		if ($panel.open) deviceLink.refresh();
		else shown = undefined;
	});
	async function copy() {
		const link = deviceLink.link();
		if (link && !(await copied.copy(link))) shown = link;
	}
</script>

{#snippet failure()}
	{#if $deviceLink.failed}
		<p class="text-destructive" role="alert">{words.failed}</p>
	{/if}
{/snippet}

<Modal.Root
	layer="system"
	openWhen={$panel.open}
	onCancel={() => panel.close()}
	focusDialog
>
	<!-- the title stays, with the way out beside it, and the rest scrolls: an app
	     may add more than a phone held sideways has room for -->
	<Modal.Title class="pr-6 text-left leading-tight" data-device-link-title
		>{words.title}</Modal.Title
	>
	<div
		class="-mx-6 -mb-6 flex max-h-[calc(100dvh-8rem)] flex-col gap-4 overflow-y-auto overscroll-contain px-6 pb-6 text-sm"
		data-testid="device-link"
	>
		<p class="text-muted-foreground">{words.intro}</p>
		{#if $deviceLink.noAddress}
			<p>{NO_WEBSITE}</p>
		{:else if $deviceLink.mine}
			<div
				class="flex flex-col gap-2 rounded-md border border-amber-500/70 bg-amber-100 p-3 text-amber-950 dark:bg-amber-950/60 dark:text-amber-100"
			>
				<p><strong>{words.warning}</strong> {words.warningDetail}</p>
				<Button
					variant="outline"
					class="h-auto min-h-9 border-amber-500/70! bg-transparent! whitespace-normal text-current! hover:bg-amber-500/20!"
					data-testid="device-link-copy"
					onclick={copy}>{$copied ? words.copied : words.copy}</Button
				>
				{#if shown}
					<p class="font-mono text-xs break-all select-all">{shown}</p>
				{/if}
			</div>
		{:else}
			<p data-testid="device-link-none">{words.noPlayer}</p>
		{/if}
		{#if $deviceLink.others.length > 0}
			<div class="flex flex-col gap-2 border-t border-border pt-4">
				<h3 class="text-xs tracking-wide text-muted-foreground uppercase">
					{words.others}
				</h3>
				{#each $deviceLink.others as other (other)}
					<Button
						variant="outline"
						class="h-auto min-h-9 justify-between gap-3 whitespace-normal"
						disabled={$deviceLink.busy}
						data-testid="device-link-other"
						onclick={() => deviceLink.playAs(other)}
					>
						<span class="font-mono">{other.slice(0, 6)}…</span>
						<span>{words.playAs}</span>
					</Button>
				{/each}
			</div>
		{/if}
		{@render failure()}
		{#if Adds}
			<div class="flex flex-col gap-2 border-t border-border pt-4 empty:hidden">
				<Adds />
			</div>
		{/if}
	</div>
</Modal.Root>

<Modal.Root
	layer="system"
	openWhen={$deviceLink.asks !== undefined}
	onCancel={() => deviceLink.dismiss()}
>
	{#if $deviceLink.asks === 'broken'}
		<Modal.Title class="pr-6 text-left leading-tight" data-device-link-title
			>{words.brokenTitle}</Modal.Title
		>
		<p class="text-sm text-muted-foreground" data-testid="device-link-broken">
			{words.brokenIntro}
		</p>
	{:else if $deviceLink.asks}
		<Modal.Title class="pr-6 text-left leading-tight" data-device-link-title
			>{words.otherTitle}</Modal.Title
		>
		<div class="flex flex-col gap-3 text-sm" data-testid="device-link-asks">
			<p class="text-muted-foreground">{words.otherIntro}</p>
			<Button
				class="h-auto min-h-9 whitespace-normal"
				disabled={$deviceLink.busy}
				data-testid="device-link-accept"
				onclick={() => deviceLink.accept()}>{words.accept}</Button
			>
			{@render failure()}
			<Button
				variant="outline"
				class="h-auto min-h-9 whitespace-normal"
				data-dismiss
				onclick={() => deviceLink.dismiss()}>{words.stay}</Button
			>
		</div>
	{/if}
</Modal.Root>
