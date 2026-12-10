import {test, expect, describe} from '../fixtures/test';

/**
 * "Notify me" in an iPhone tab (demo-fixes DF9, the human's report on iOS
 * 18.3.2). iOS gives push to a web app only once it is on the Home Screen, so
 * a Safari tab has no PushManager and the line said only "This browser cannot
 * receive push notifications". It now gives the steps, before any sign-in
 * (signing in would not help). Chromium with an iPhone's user agent is enough
 * for the app's side, with PushManager removed as an iOS tab has none:
 * `pushNeedsHomeScreen` (#lib/core/install) reads the agent and the display
 * mode. The store's cases, the app's switch included, are in
 * `test/lib/push/notifications.test.ts`.
 */
const PUSH_SERVER = process.env.E2E_PUSH_SERVER!;

describe('Demo Page - notifications in an iPhone tab', () => {
	test.skip(!PUSH_SERVER, 'the run did not start the notifier');
	test.use({
		userAgent:
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
	});

	test('says how: Share, then Add to Home Screen', async ({page}) => {
		// as in an iOS tab: no PushManager
		await page.addInitScript(() => {
			delete (window as {PushManager?: unknown}).PushManager;
		});
		await page.goto('/demo');
		const toggle = page.getByTestId('notify-me');
		await expect(toggle).toHaveAttribute('data-status', 'unsupported', {
			timeout: 30_000,
		});
		await expect(page.getByTestId('notify-me-home-screen')).toHaveText(
			/tap Share, then Add to Home Screen/,
		);
		await expect(page.getByTestId('notify-me-sign-in')).toHaveCount(0);
	});
});
