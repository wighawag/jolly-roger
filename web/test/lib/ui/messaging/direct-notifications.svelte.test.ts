import {describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {writable} from 'svelte/store';
import DirectNotifications from '#lib/ui/messaging/DirectNotifications.svelte';
import type {NotificationSwitch, SwitchState} from '#lib/push/switch.js';

/**
 * "Notify me of direct messages", the messages pane's switch (demo-fixes
 * DF19c): missiv's sender on this subscription, on or off, with the reason
 * when it cannot be turned on, and never calling the subscription a device.
 */
function fakeSwitch(initial: SwitchState, oneAccountPerDevice = true) {
	const state = writable<SwitchState>(initial);
	const notifications: NotificationSwitch = {
		subscribe: state.subscribe,
		sender: 'missiv',
		oneAccountPerDevice,
		enable: vi.fn(async () => {}),
		switchHere: vi.fn(async () => {}),
		disable: vi.fn(async () => {}),
		signIn: vi.fn(async () => {}),
		acknowledgeError: vi.fn(),
	};
	return {notifications, state};
}

describe('Notify me of direct messages', () => {
	it('turns on from off, and off from on', async () => {
		const {notifications, state} = fakeSwitch({status: 'off', busy: false});
		const screen = await render(DirectNotifications, {notifications});
		const button = screen.getByTestId('direct-notifications-switch');
		await expect.element(button).toHaveAttribute('aria-checked', 'false');
		await expect
			.element(button)
			.toHaveTextContent('Notify me of direct messages');
		await button.click();
		expect(notifications.enable).toHaveBeenCalledOnce();

		state.set({status: 'on', busy: false});
		await expect.element(button).toHaveAttribute('aria-checked', 'true');
		await button.click();
		expect(notifications.disable).toHaveBeenCalledOnce();
	});

	it('says when notifications here go to another account', async () => {
		const {notifications} = fakeSwitch({
			status: 'unregistered',
			busy: false,
			otherAccounts: ['0x0000000000000000000000000000000000000002'],
		});
		const screen = await render(DirectNotifications, {notifications});
		await expect
			.element(screen.getByTestId('direct-notifications-other-account'))
			.toHaveTextContent('Notifications here go to another account');
		expect(screen.container.textContent).not.toMatch(/device|browser/i);
	});

	it('gives the Home Screen steps on an iPhone tab, and no switch', async () => {
		const {notifications} = fakeSwitch({
			status: 'unsupported',
			hint: 'home-screen',
			busy: false,
		});
		const screen = await render(DirectNotifications, {notifications});
		await expect
			.element(screen.getByTestId('direct-notifications'))
			.toHaveTextContent('Add to Home Screen');
		await expect
			.element(screen.getByTestId('direct-notifications-switch'))
			.not.toBeInTheDocument();
	});

	it('sends a packaged app to the website, and shows no switch', async () => {
		const {notifications} = fakeSwitch({
			status: 'unsupported',
			hint: 'website',
			busy: false,
		});
		const screen = await render(DirectNotifications, {notifications});
		await expect
			.element(screen.getByTestId('direct-notifications'))
			.toHaveTextContent('on the website, with the same account');
		await expect
			.element(screen.getByTestId('direct-notifications-switch'))
			.not.toBeInTheDocument();
	});

	it('shows the failure, such as the most places reached', async () => {
		const {notifications} = fakeSwitch({
			status: 'off',
			busy: false,
			error: {
				toString: () =>
					'You are notified in 20 places already: remove one under Where you are notified in the menu.',
			},
		});
		const screen = await render(DirectNotifications, {notifications});
		await expect
			.element(screen.getByTestId('direct-notifications-error'))
			.toHaveTextContent('remove one under Where you are notified');
	});

	it('says why it cannot be turned on: blocked, or no worker', async () => {
		for (const [state, text] of [
			[{status: 'denied', busy: false}, 'blocked for this site'],
			[
				{status: 'denied', packaged: true, busy: false},
				'blocked for this app: allow them in the settings of your device',
			],
			// a packaged app that has no push: iOS, macOS, Windows, Linux, or no module
			[
				{
					status: 'unsupported',
					packaged: true,
					hint: 'website',
					busy: false,
				},
				'cannot receive notifications on this device yet. Turn them on in your browser, on the website',
			],
			[
				{status: 'unsupported', packaged: true, busy: false},
				'This app cannot receive notifications on this device.',
			],
			[
				{status: 'no-worker', worker: 'unavailable', busy: false},
				"the app's service worker",
			],
		] as const) {
			const {notifications} = fakeSwitch(state as SwitchState);
			const screen = await render(DirectNotifications, {notifications});
			await expect
				.element(screen.getByTestId('direct-notifications'))
				.toHaveTextContent(text);
			await expect
				.element(screen.getByTestId('direct-notifications-switch'))
				.not.toBeInTheDocument();
			screen.unmount();
		}
	});

	it('says when messages only come while the app is open', async () => {
		const {notifications} = fakeSwitch({
			status: 'on',
			packaged: true,
			onlyWhileOpen: true,
			busy: false,
		});
		const screen = await render(DirectNotifications, {notifications});
		await expect
			.element(screen.getByTestId('direct-notifications'))
			.toHaveTextContent('Only while the app is open.');
	});

	it('is not shown where notifications are not configured', async () => {
		const {notifications} = fakeSwitch({status: 'not-configured'});
		const screen = await render(DirectNotifications, {notifications});
		await expect
			.element(screen.getByTestId('direct-notifications'))
			.not.toBeInTheDocument();
	});
});
