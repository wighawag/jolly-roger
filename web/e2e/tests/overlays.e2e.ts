import type {Page} from '@playwright/test';
import {test, expect, describe} from '../fixtures/test';
import {LAYOUT_SHELL_ROUTE} from '#app-specific/e2e';

/**
 * The behaviour ADR-0004 (`work` branch) exists to guarantee, driven
 * through a real browser because the things most likely to break it are a real
 * browser's: the history stack, the back gesture, and paint order.
 *
 * The navbar drawer is the subject rather than the transaction inspector
 * because it needs no wallet, no node state and no in-flight transaction, so a
 * failure here means the mechanism broke rather than that a fixture drifted.
 * The inspector has its own suite in pending-operation.e2e.ts.
 *
 * OPENED ON `LAYOUT_SHELL_ROUTE` (`#app-specific/e2e`), a page the app says
 * carries the navbar, never on a literal `/` or the main page: either may
 * declare no navbar (`NO_CHROME`), and has then no drawer to open.
 */
describe('View overlays and navigation', () => {
	// Scoped to the layer containers `+layout.svelte` declares, which is also an
	// assertion: each overlay has to land in its own layer. They share z-50, so
	// paint order is DOM order, and the containers are what make that order
	// deliberate rather than a consequence of where a component happens to live.
	const drawerOf = (page: Page) =>
		page.locator('#--layer-drawer [role="dialog"]');
	/** A VIEW overlay: the app asking or showing something because the user acted. */
	const modalOf = (page: Page) =>
		page.locator('#--layer-modals [role="dialog"]');
	/**
	 * A SYSTEM overlay: visibility derived from domain state, so it lives one
	 * layer up and covers both the drawer and any view modal. Naming the layer is
	 * half the assertion (see above): a system modal that landed in the ordinary
	 * modal layer would still be visible, and would still be a bug.
	 */
	const systemModalOf = (page: Page) =>
		page.locator('#--layer-system [role="dialog"]');

	/**
	 * The navbar is prerendered, so the button exists before the app can answer
	 * it: a click during hydration is swallowed and the drawer never opens. Retry
	 * until it takes, as home.e2e.ts does for the same reason.
	 */
	async function openDrawer(page: Page) {
		await expect(async () => {
			await page.getByLabel('Open menu').click();
			await expect(drawerOf(page)).toBeVisible({timeout: 2000});
		}).toPass({timeout: 30000});
	}

	test('closes when a link inside it navigates the page', async ({page}) => {
		await page.goto(LAYOUT_SHELL_ROUTE);
		await openDrawer(page);

		await drawerOf(page).getByRole('link', {name: 'Explorer'}).click();

		await expect(page).toHaveURL(/\/explorer\/?(\?.*)?$/);
		// The overlay belonged to the page it was opened from: it does not come
		// along. This is the bug that started ADR-0004.
		await expect(drawerOf(page)).toHaveCount(0);
	});

	test('leads home from any other page, and is not offered on home', async ({
		page,
	}) => {
		// The bar's page links are the first thing to go on a narrow screen or a
		// skinned full-bleed page, and then the drawer is the only navigation left.
		// `/explorer/` because every app in this tree has it.
		await page.goto('/explorer/');
		await openDrawer(page);
		await drawerOf(page).getByTestId('drawer-home').click();

		await expect(page).toHaveURL(/\/(\?.*)?$/);
		await expect(page).not.toHaveURL(/explorer/);
		await expect(drawerOf(page)).toHaveCount(0);

		// A home page that declares no navbar has no drawer, so nothing there to
		// offer home. Asked for as the home page settles: the URL changes before
		// the page left behind is gone, and its navbar with it.
		const noNavbar = page.locator('[data-app-no-navbar]');
		await expect(async () => {
			if ((await noNavbar.count()) > 0) return;
			await page.getByLabel('Open menu').click({timeout: 2000});
			await expect(drawerOf(page)).toBeVisible({timeout: 2000});
		}).toPass({timeout: 30000});
		if ((await noNavbar.count()) > 0) return;
		// The drawer's content is there, so what is missing from it is missing.
		await expect(
			drawerOf(page).getByRole('button', {name: 'Cancel', exact: true}),
		).toBeVisible();
		await expect(drawerOf(page).getByTestId('drawer-home')).toHaveCount(0);
	});

	test('the back gesture closes it instead of leaving the page', async ({
		page,
	}) => {
		await page.goto(LAYOUT_SHELL_ROUTE);
		await openDrawer(page);
		const urlWithOverlayOpen = page.url();

		// Opening pushed a history entry of our own, so back has something of ours
		// to consume and the user stays where they were. On a phone this is the
		// only dismiss gesture there is: there is no ESC.
		await page.goBack();

		await expect(drawerOf(page)).toHaveCount(0);
		// Same page, and the URL never changed: a prompt overlay is not addressable.
		expect(page.url()).toBe(urlWithOverlayOpen);
	});

	test('opens, and closes on back, on a page that matches no route', async ({
		page,
	}) => {
		// The client-rendered error page (the static host's SPA fallback). Kit 3
		// refuses a shallow navigation to a URL that resolves to no route, where
		// 2.x's `pushState` resolved nothing, so the drawer's history entry here
		// is the case the navigation driver falls back for.
		await page.goto('/no-such-page-k5d/');
		await expect(page.getByText('Page Not Found')).toBeVisible();
		const url = page.url();
		await openDrawer(page);
		// Still open once the driver's push has settled.
		await page.waitForTimeout(500);
		await expect(drawerOf(page)).toBeVisible();

		await page.goBack();
		await expect(drawerOf(page)).toHaveCount(0);
		expect(page.url()).toBe(url);
	});

	test('the overlay layers are declared, applied, and ordered', async ({
		page,
	}) => {
		await page.goto('/');

		const layers = await page.evaluate(() =>
			[...document.querySelectorAll('[data-layer]')].map((el) => ({
				layer: (el as HTMLElement).dataset.layer,
				z: Number(getComputedStyle(el).zIndex),
				position: getComputedStyle(el).position,
			})),
		);

		// The order every floating surface in the app is ranked by. Assert the
		// intent, not the numbers: what matters is that a modal covers a toast and
		// a toast covers the drawer, whatever values app.css gives them.
		expect(layers.map((l) => l.layer)).toEqual([
			'drawer',
			'notice',
			'toast',
			'modal',
			'system',
			'popover',
			'progress',
		]);

		for (const layer of layers) {
			// `position: relative` plus a real z-index is what makes a layer a
			// stacking context, which is what confines each surface's own z-index
			// (shadcn's z-50, sonner's 999999999) to its layer. A NaN z means the
			// rule or the custom property went missing, and the whole scheme is off.
			expect(layer.position, `${layer.layer} layer is positioned`).toBe(
				'relative',
			);
			expect(layer.z, `${layer.layer} layer has a z-index`).not.toBeNaN();
		}

		const zs = layers.map((l) => l.z);
		expect(zs, 'layers must be strictly increasing').toEqual(
			[...zs].sort((a, b) => a - b),
		);
		expect(new Set(zs).size, 'no two layers share a z-index').toBe(zs.length);
	});

	test('a system modal raised from inside the drawer sits on top of it', async ({
		page,
	}) => {
		await page.goto(LAYOUT_SHELL_ROUTE);
		await openDrawer(page);

		await drawerOf(page)
			.getByRole('button', {name: /^connect$/i})
			.click();

		// The wallet picker is part of the connection flow, so it is a SYSTEM
		// overlay and belongs in the layer above the drawer AND above ordinary
		// modals. Asserting the container is what would catch it silently moving
		// back down, which is the state this whole layer exists to prevent.
		const modal = systemModalOf(page).first();
		await expect(modal).toBeVisible({timeout: 30000});
		await expect(modalOf(page)).toHaveCount(0);

		// The real assertion is HITTABILITY, not visibility: the bug this guards
		// against left the wallet picker on screen with the drawer's dimming overlay
		// swallowing every click on it. A trial click runs Playwright's actionability
		// checks, including "receives pointer events", without connecting a wallet.
		await modal
			.getByRole('button')
			.first()
			.click({trial: true, timeout: 10000});
	});
});
