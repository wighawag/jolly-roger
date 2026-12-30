<script lang="ts">
	// "Notify me of direct messages", the messages pane's switch (demo-fixes
	// DF19c): renders missiv's switch over this subscription (#lib/push/switch.js,
	// composed in context/services.ts) and calls its actions. Every decision is the
	// store's; this only says which state it is in. It never calls the
	// subscription a device or a browser.
	import {Spinner} from '#lib/shadcn/ui/spinner/index.js';
	import BellIcon from '@lucide/svelte/icons/bell';
	import BellOffIcon from '@lucide/svelte/icons/bell-off';
	import type {NotificationSwitch} from '#lib/push/switch.js';

	let {notifications}: {notifications: NotificationSwitch} = $props();

	const others = $derived(
		$notifications.status === 'not-configured'
			? []
			: ($notifications.otherAccounts ?? []),
	);
	const on = $derived($notifications.status === 'on');
	const switchable = $derived(
		$notifications.status === 'on' ||
			$notifications.status === 'off' ||
			$notifications.status === 'unregistered',
	);
</script>

{#if $notifications.status !== 'not-configured' && $notifications.status !== 'no-account'}
	<div
		class="flex flex-col gap-1 rounded-md bg-muted/50 px-3 py-2 text-sm"
		data-testid="direct-notifications"
		data-status={$notifications.status}
	>
		{#if $notifications.status === 'unsupported'}
			{#if $notifications.hint === 'home-screen'}
				<p class="text-muted-foreground">
					Direct messages are notified once the app is on your Home Screen: tap
					Share, then Add to Home Screen.
				</p>
			{:else if $notifications.hint === 'website'}
				<p class="text-muted-foreground">
					This app cannot receive notifications on this device yet. Turn them on
					in your browser, on the website, with the same account.
				</p>
			{:else if $notifications.packaged}
				<p class="text-muted-foreground">
					This app cannot receive notifications on this device.
				</p>
			{:else}
				<p class="text-muted-foreground">
					This browser cannot receive push notifications.
				</p>
			{/if}
		{:else if $notifications.status === 'denied'}
			<p class="text-muted-foreground">
				{#if $notifications.packaged}
					Notifications are blocked for this app: allow them in the settings of
					your device.
				{:else}
					Notifications are blocked for this site in the browser's settings.
				{/if}
			</p>
		{:else if $notifications.status === 'no-worker'}
			<p class="text-muted-foreground">
				Notifications need the app's service worker, which did not start.
			</p>
		{:else if $notifications.status === 'loading'}
			<span class="flex items-center gap-2 text-muted-foreground"
				><Spinner class="h-4 w-4" /> Notifications...</span
			>
		{:else if switchable}
			<button
				role="switch"
				aria-checked={on}
				disabled={$notifications.busy}
				class="flex w-full items-center justify-between gap-2 text-left disabled:opacity-60"
				data-testid="direct-notifications-switch"
				onclick={() => (on ? notifications.disable() : notifications.enable())}
			>
				<span class="flex items-center gap-2">
					{#if on}<BellIcon class="h-4 w-4" />{:else}<BellOffIcon
							class="h-4 w-4"
						/>{/if}
					Notify me of direct messages
				</span>
				{#if $notifications.busy}
					<Spinner class="h-4 w-4" />
				{:else}
					<span
						class="relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors {on
							? 'bg-primary'
							: 'bg-input'}"
					>
						<span
							class="absolute top-0.5 h-4 w-4 rounded-full bg-background shadow transition-transform {on
								? 'translate-x-4'
								: 'translate-x-0.5'}"
						></span>
					</span>
				{/if}
			</button>
			{#if $notifications.onlyWhileOpen}
				<p class="text-xs text-muted-foreground">Only while the app is open.</p>
			{/if}
			{#if !on && others.length > 0 && notifications.oneAccountPerDevice}
				<p
					class="text-xs text-muted-foreground"
					data-testid="direct-notifications-other-account"
				>
					Notifications here go to {others.length > 1
						? 'other accounts'
						: 'another account'}: turning this on moves them to this one.
				</p>
			{/if}
		{/if}
		{#if $notifications.error}
			<p class="text-destructive" data-testid="direct-notifications-error">
				{String($notifications.error)}
				<button
					class="ml-2 underline"
					onclick={() => notifications.acknowledgeError()}>dismiss</button
				>
			</p>
		{/if}
	</div>
{/if}
