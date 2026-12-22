import {expect, type Locator, type Page} from '@playwright/test';

/**
 * Open the messages panel, closed until now, as the launcher does.
 *
 * AN APP MAY SHOW NO LAUNCHER (`MESSAGING_LAUNCHER` of its `#app-specific`
 * module, `src/lib/context/messaging-launcher.ts`), and the panel is still
 * there. The page says which it is: the launcher, or the hidden handle the
 * panel renders where the app declared none. On the handle this calls what the
 * launcher calls, so a suite about messaging holds in that app, with nothing
 * for the app to declare a second time. A launcher that is merely missing has
 * no handle, and fails here.
 *
 * For the app's own pages: a world in the tab takes `globalThis.context` over
 * once it is up, and its messaging is not the panel's.
 */
export async function openMessages(page: Page): Promise<Locator> {
	const launcher = page.getByTestId('messaging-launcher');
	const declaredNone = page.locator('[data-app-no-messaging-launcher]');
	await expect(launcher.or(declaredNone)).toBeAttached({timeout: 30_000});
	if ((await declaredNone.count()) === 0) {
		await launcher.click();
	} else {
		await page.waitForFunction(
			() => !!(globalThis as any).context?.messaging?.panel,
		);
		await page.evaluate(() =>
			(globalThis as any).context.messaging.panel.toggle(),
		);
	}
	const panel = page.getByTestId('messaging-panel');
	await expect(panel).toBeVisible();
	return panel;
}
