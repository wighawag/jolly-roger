import type {Page} from '@playwright/test';
import {test, expect, describe, waitForAppReady} from '../fixtures/test';
import {LAYOUT_SHELL_ROUTE} from '#app-specific/e2e';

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
 * overflows, so every descendant runs the same case whatever it adds, and on
 * `LAYOUT_SHELL_ROUTE`, since a home page may have no navbar.
 */
describe('Navbar panel on a short screen', () => {
	// The HEIGHT is the case. 480 wide leaves room for every descendant's bar
	// beside the desktop browser's scrollbar gutters (15px each side here): at
	// 390, bomber-world's bar and template-zk-game's run their menu button into
	// the gutter, where a click lands on `html`.
	test.use({viewport: {width: 480, height: 300}});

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
		await page.goto(LAYOUT_SHELL_ROUTE);
		await waitForAppReady(page);
		await openDrawer(page);
		const drawer = drawerOf(page);
		// Slid fully in (vaul animates it from the right edge for half a second).
		await expect
			.poll(async () => {
				const b = await drawer.boundingBox();
				return b ? Math.floor(b.x + b.width) : Infinity;
			})
			.toBeLessThanOrEqual(page.viewportSize()!.width);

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

		// A wheel scrolls it down, and never sideways: vaul paints an
		// over-drag's gap with a `::after` twice the drawer's width beside it,
		// which the panel would otherwise scroll to (by 300px here).
		const box = (await drawer.boundingBox())!;
		await drawer.evaluate((el) => (el.scrollTop = 0));
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.wheel(0, 150);
		await expect
			.poll(() => drawer.evaluate((el) => el.scrollTop))
			.toBeGreaterThan(0);
		await page.mouse.wheel(300, 0);
		await page.waitForTimeout(500);
		expect(await drawer.evaluate((el) => el.scrollLeft)).toBe(0);
	});
});
