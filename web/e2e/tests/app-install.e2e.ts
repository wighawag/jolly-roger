import type {Page} from '@playwright/test';
import {test, expect, describe, waitForAppReady} from '../fixtures/test';
import {LAYOUT_SHELL_ROUTE} from '#app-specific/e2e';

/**
 * The menu offers to install the app (demo-fixes DF9, the human's idea).
 *
 * A Chromium browser that finds the app installable fires
 * `beforeinstallprompt`; the menu then offers "Install the app", which shows
 * the browser's own prompt. A headless browser never fires it, so the test does,
 * with a prompt that records being shown. iPhone and iPad have no such event:
 * the menu gives the Add to Home Screen steps there (also the only way an iOS
 * web app gets push). The menu is the navbar's, so the page is one that carries
 * it, `LAYOUT_SHELL_ROUTE`: a home page may have no navbar. Unit cases, the
 * app's switches included, are in `test/lib/core/install/`.
 */
const drawerOf = (page: Page) =>
	page.locator('#--layer-drawer [role="dialog"]');

/** Retried: a click during hydration is swallowed (see overlays.e2e.ts). */
async function openDrawer(page: Page) {
	await expect(async () => {
		await page.getByLabel('Open menu').click();
		await expect(drawerOf(page)).toBeVisible({timeout: 2000});
	}).toPass({timeout: 30000});
}

describe('Installing the app from the menu', () => {
	test('offers nothing while the browser has not said it is installable', async ({
		page,
	}) => {
		await page.goto(LAYOUT_SHELL_ROUTE);
		await waitForAppReady(page);
		await openDrawer(page);
		await expect(drawerOf(page).getByText('Gas Price')).toBeVisible();
		await expect(page.getByTestId('install-app')).toHaveCount(0);
	});

	test("shows the browser's install prompt", async ({page}) => {
		await page.goto(LAYOUT_SHELL_ROUTE);
		await waitForAppReady(page);
		const defaultPrevented = await page.evaluate(() => {
			const event = new Event('beforeinstallprompt', {cancelable: true});
			const w = window as unknown as {prompted: number};
			w.prompted = 0;
			Object.assign(event, {
				prompt: async () => {
					w.prompted++;
				},
				userChoice: Promise.resolve({outcome: 'accepted', platform: 'web'}),
			});
			window.dispatchEvent(event);
			return event.defaultPrevented;
		});
		expect(defaultPrevented, 'kept for the menu').toBe(true);

		await openDrawer(page);
		const install = drawerOf(page).getByTestId('install-app-prompt');
		await expect(install).toHaveText(/Install the app/);
		await install.click();
		await expect
			.poll(() =>
				page.evaluate(() => (window as unknown as {prompted: number}).prompted),
			)
			.toBe(1);
		// a prompt is good once
		await expect(page.getByTestId('install-app')).toHaveCount(0);
	});

	describe('on an iPhone', () => {
		test.use({
			userAgent:
				'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
		});

		test('gives the Add to Home Screen steps', async ({page}) => {
			await page.goto(LAYOUT_SHELL_ROUTE);
			await waitForAppReady(page);
			await openDrawer(page);
			const row = drawerOf(page).getByTestId('install-app');
			await expect(row).toHaveAttribute('data-kind', 'home-screen');
			await expect(page.getByTestId('install-app-steps')).toBeHidden();
			await row.getByTestId('install-app-home-screen').click();
			await expect(page.getByTestId('install-app-steps')).toHaveText(
				/Tap Share.*then Add to Home Screen/s,
			);
		});
	});
});
