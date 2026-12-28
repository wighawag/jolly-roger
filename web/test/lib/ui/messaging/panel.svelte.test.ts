import {afterEach, beforeEach, describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {writable} from 'svelte/store';
import MessagingPanel from '#lib/ui/messaging/MessagingPanel.svelte';
import {createMessaging} from '#lib/messaging/messaging.js';

/**
 * R2 of the service-layers spec, in the browser: with PUBLIC_MISSIV unset the
 * app still runs, the launcher is there, and the panel says messaging is not
 * configured (rather than failing, or showing a chat that cannot connect).
 */
describe('the messaging panel, not configured', () => {
	it('opens from its launcher and says messaging is not configured', async () => {
		// the drawer layer the panel portals into, as +layout.svelte renders it
		const layer = document.createElement('div');
		layer.id = '--layer-drawer';
		document.body.appendChild(layer);

		const messaging = createMessaging({
			config: undefined,
			account: writable(undefined),
			signOwnership: vi.fn(),
		});
		const screen = await render(MessagingPanel, {messaging});

		await screen.getByTestId('messaging-launcher').click();
		await expect
			.element(screen.getByTestId('messaging-not-configured'))
			.toHaveTextContent('Messaging is not configured for this app.');
		await expect
			.element(screen.getByTestId('messaging-panel'))
			.toHaveAttribute('data-status', 'not-configured');
		layer.remove();
	});

	it('says what a packaged app with no website is missing', async () => {
		const layer = document.createElement('div');
		layer.id = '--layer-drawer';
		document.body.appendChild(layer);

		const messaging = createMessaging({
			config: 'no-website',
			account: writable(undefined),
			signOwnership: vi.fn(),
		});
		const screen = await render(MessagingPanel, {messaging});

		await screen.getByTestId('messaging-launcher').click();
		await expect
			.element(screen.getByTestId('messaging-not-configured'))
			.toHaveTextContent('packaged without the address of its website');
		layer.remove();
	});
});

// An app whose own controls hold the bottom-left corner (a game's HUD, which
// covered the launcher on template-commit-reveal's /play) moves the launcher.
describe('the messaging launcher, in its corner', () => {
	// the drawer layer the panel portals into, as +layout.svelte renders it
	let layer: HTMLDivElement;
	beforeEach(() => {
		layer = document.createElement('div');
		layer.id = '--layer-drawer';
		document.body.appendChild(layer);
	});
	afterEach(() => layer.remove());

	const messaging = () =>
		createMessaging({
			config: undefined,
			account: writable(undefined),
			signOwnership: vi.fn(),
		});

	it('sits bottom-left by default', async () => {
		const screen = await render(MessagingPanel, {messaging: messaging()});
		const launcher = screen.getByTestId('messaging-launcher');
		await expect
			.element(launcher)
			.toHaveAttribute('data-corner', 'bottom-left');
		await expect.element(launcher).toHaveClass('left-4');
	});

	it('sits bottom-right when the app asks', async () => {
		const screen = await render(MessagingPanel, {
			messaging: messaging(),
			corner: 'bottom-right',
		});
		const launcher = screen.getByTestId('messaging-launcher');
		await expect
			.element(launcher)
			.toHaveAttribute('data-corner', 'bottom-right');
		await expect.element(launcher).toHaveClass('right-4');
		await expect.element(launcher).not.toHaveClass('left-4');
	});

	// The launcher is not the panel's only way in: a clicked direct-message
	// notification calls `openConversation`, which must still show something.
	it('is not there when the app declares none, and the panel still opens', async () => {
		const store = messaging();
		const screen = await render(MessagingPanel, {
			messaging: store,
			launcher: false,
		});
		await expect
			.element(screen.getByTestId('messaging-launcher'))
			.not.toBeInTheDocument();
		// what the e2e suites tell a declared absence by
		expect(
			screen.container.querySelector('[data-app-no-messaging-launcher]'),
		).not.toBeNull();

		store.panel.openConversation('0x00000000000000000000000000000000000d0d0d');
		await expect
			.element(screen.getByTestId('messaging-panel'))
			.toBeInTheDocument();
	});
});
