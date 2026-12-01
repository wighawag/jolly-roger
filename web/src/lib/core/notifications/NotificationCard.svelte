<script lang="ts">
	import * as Card from '#ui/card/index.js';
	import {Button} from '#lib/core/ui/button/index.js';
	import {fly} from 'svelte/transition';
	import {cn} from '#lib/core/utils/tailwind/index.js';
	import type {
		NotificationAction,
		NotificationClasses,
		NotificationData,
		NotificationLayout,
	} from './view';

	interface Props {
		actions: NotificationAction[];
		notification: NotificationData;
		/** a panel in a stack, or one row across the page */
		layout?: NotificationLayout;
		class?: string;
		classes?: Partial<NotificationClasses>;
	}

	const {
		notification,
		actions,
		layout = 'card',
		class: className = '',
		classes = {},
	}: Props = $props();
</script>

<!--
	THE PAINT OF A NOTIFICATION, here on shadcn's Card and Button: the one
	notification file this kit rewrites. The behaviour (which notifications, their
	actions, the live region they are announced in) is the root's, in
	`./Notifications.svelte`, `../service-worker/VersionAndInstallNotfications.svelte`
	and `./view.ts`.

	Enters with fly transition from right
-->
<div
	class={cn(
		// Positioning and layout only - no colors/styling
		'pointer-events-auto w-full',
		layout === 'banner' ? 'max-w-2xl' : 'max-w-sm',
		className,
		classes.root,
	)}
	transition:fly={{delay: 250, duration: 300, x: +100}}
>
	<Card.Root class={layout === 'banner' ? 'py-2' : 'py-3'}>
		<div class="flex items-start gap-3 px-4">
			<div
				class={cn(
					'flex flex-1 flex-col',
					layout === 'banner'
						? 'gap-3 sm:flex-row sm:items-center sm:justify-between'
						: 'gap-1',
				)}
			>
				<div class="flex items-start gap-3">
					{#if notification.icon}
						<img src={notification.icon} alt="icon" class="size-6 shrink-0" />
					{:else}
						<svg
							class="size-6 shrink-0"
							fill="none"
							viewBox="0 0 24 24"
							stroke-width="1.5"
							stroke="currentColor"
							aria-hidden="true"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								d="M2.25 13.5h3.86a2.25 2.25 0 0 1 2.012 1.244l.256.512a2.25 2.25 0 0 0 2.013 1.244h3.218a2.25 2.25 0 0 0 2.013-1.244l.256-.512a2.25 2.25 0 0 1 2.013-1.244h3.859m-19.5.338V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 0 0-2.15-1.588H6.911a2.25 2.25 0 0 0-2.15 1.588L2.35 13.177a2.25 2.25 0 0 0-.1.661Z"
							/>
						</svg>
					{/if}
					<!-- a raw error, a hash or an address wraps inside the card -->
					<div class="flex min-w-0 flex-col gap-1 wrap-anywhere">
						<Card.Title class={classes.title}>{notification.title}</Card.Title>
						{#if notification.body}
							<Card.Description class={classes.body}
								>{notification.body}</Card.Description
							>
						{/if}
					</div>
				</div>

				{#if actions.length > 0}
					<div class={cn('flex justify-end gap-2', classes.actions)}>
						{#each actions as action}
							<Button
								variant={action.primary ? 'default' : 'ghost'}
								size="sm"
								class={cn(
									action.primary ? classes.primaryButton : classes.button,
								)}
								onclick={() => action.onClick()}
							>
								{action.label}
							</Button>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</Card.Root>
</div>
