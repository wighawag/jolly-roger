import type {Page} from '@playwright/test';
import {test, expect, describe, waitForAppReady} from '../fixtures/test';

/**
 * The navbar panel on a screen shorter than its content (demo-fixes DF2).
 *
 * The panel is a fixed drawer the height of the viewport. Its rows used to sit
 * straight in it, so on a phone (where a variant's sync and browser-access rows
 * make it long) the bottom ran off the screen with nothing to scroll: the links
 * and the footer's Cancel were unreachable. The panel scrolls now, and its
 * footer stays on screen.
 *
 * Measured disconnected, on a screen short enough that even this node's panel
 * overflows, so every descendant runs the same case whatever it adds.
 */
describe('Navbar panel on a short screen', () => {
	test.use({viewport: {width: 360, height: 300}});

	const drawerOf = (page: Page) =>
		page.locator('#--layer-drawer [role="dialog"]');

	/** Retried: a click during hydration is swallowed (see overlays.e2e.ts). */
	async function openDrawer(page: Page) {
		await expect(async () => {
			await page.getByLabel('Open menu').click();
			await expect(drawerOf(page)).toBeVisible({timeout: 2000});
		}).toPass({timeout: 30000});
	}

	async function withinViewport(page: Page, name: string, box: unknown) {
		const b = box as {y: number; height: number} | null;
		const height = page.viewportSize()!.height;
		expect(b, `${name} has a box`).not.toBeNull();
		expect(b!.y, `${name} top`).toBeGreaterThanOrEqual(0);
		expect(b!.y + b!.height, `${name} bottom`).toBeLessThanOrEqual(height);
	}

	test('keeps Cancel on screen and scrolls the rest into reach', async ({
		page,
	}) => {
		await page.goto('/');
		await waitForAppReady(page);
		await openDrawer(page);
		const drawer = drawerOf(page);

		// The footer is pinned: on screen without scrolling anything.
		const cancel = drawer.getByRole('button', {name: 'Cancel', exact: true});
		await withinViewport(page, 'Cancel', await cancel.boundingBox());

		// The rest scrolls under it: the drawer is a scroll container a finger
		// can pan (vaul's `touch-action: none` overridden), and scrolled to its
		// end, the row just above the footer is in view, clear of the footer.
		const geometry = await drawer.evaluate((el) => {
			const footer = el.querySelector('[data-slot="drawer-footer"]')!;
			const last = footer.previousElementSibling!;
			el.scrollTop = el.scrollHeight;
			return {
				overflows: el.scrollHeight > el.clientHeight,
				touchAction: getComputedStyle(el).touchAction,
				lastBottom: last.getBoundingClientRect().bottom,
				footerTop: footer.getBoundingClientRect().top,
			};
		});
		expect(geometry.overflows, 'the case is exercised').toBe(true);
		expect(geometry.touchAction).toBe('pan-y');
		expect(geometry.lastBottom).toBeLessThanOrEqual(geometry.footerTop + 1);
		await withinViewport(page, 'Cancel', await cancel.boundingBox());
	});
});
