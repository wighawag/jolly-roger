import type {Page} from '@playwright/test';
import {test, expect, describe, waitForAppReady} from '../fixtures/test';
import {LAYOUT_SHELL_ROUTE, SMOKE_ROUTES} from '#app-specific/e2e';

/**
 * The height contract `+layout.svelte` states, measured in a real browser
 * because every part of it is a used value: percentage resolution, flex
 * leftover space, and what the viewport says it is.
 *
 * WHAT IS BEING PINNED, in one sentence: the content region is exactly what the
 * chrome leaves, so a bar appearing SHRINKS the page instead of pushing it past
 * the fold. The bug it replaces was silent - an app that asked for a
 * viewport-tall surface got one, plus a navbar, and overflowed by the height of
 * the navbar - and it was silent in the TEMPLATE, so every descendant inherited
 * it armed.
 *
 * MEASURED ON `LAYOUT_SHELL_ROUTE` (`#app-specific/e2e`), the page the app names for
 * it, never on a literal `/`: a home page may be full-bleed, with its chrome
 * floating over it, and that is a different contract (the last test walks it).
 */
describe('The layout height shell', () => {
	/** The region the page is rendered into, named by the layout. */
	const contentOf = (page: Page) => page.locator('[data-app-content]');

	/**
	 * Go to the page every test here measures, and check THE PRECONDITION of
	 * them all: it is a page the shell reserves the chrome's space on. In each
	 * test rather than once, so a test run alone on a floating page says what
	 * is wrong instead of failing on a measurement. The attribute is in the
	 * prerendered page (the layout decides it from the page's data), so it is
	 * there as soon as the navigation returns.
	 */
	async function openTheMeasuredPage(page: Page) {
		await page.goto(LAYOUT_SHELL_ROUTE);
		expect(
			await page.locator('[data-app-shell-floating]').count(),
			`${LAYOUT_SHELL_ROUTE} has floating chrome: name a page with the ordinary chrome as LAYOUT_SHELL_ROUTE in the module #app-specific/e2e names (e2e/routes.ts by default)`,
		).toBe(0);
	}

	/**
	 * Boxes as the browser resolved them, plus the two viewport facts the
	 * assertions are made against. One evaluate, so nothing can change between
	 * the measurements.
	 */
	async function geometry(page: Page) {
		return page.evaluate(() => {
			const rect = (selector: string) => {
				const el = document.querySelector(selector);
				return el ? el.getBoundingClientRect() : undefined;
			};
			const doc = document.documentElement;
			return {
				// `[data-app-navbar]`, never a tag. The element that IS the fixed
				// chrome is the app's choice: `<nav>` here, a `<header>` bracketing the
				// bar with rules in a descendant. Measuring `nav` there is short by the
				// bottom rule and fails looking like a layout bug. The attribute is part
				// of the shell's contract, see the `navbar` prop in AppShell.svelte.
				nav: rect('[data-app-navbar]'),
				// The space the shell RESERVES, read rather than restated, and read as
				// the shell's computed `padding-top` rather than from `--navbar-height`
				// directly. The variable's value is a LENGTH, `3rem`, so parsing it
				// yields 3 and every comparison against a pixel measurement is wrong by
				// a factor of the root font size. `padding-top` is the same declaration
				// already resolved to px by the browser, and it is also the thing that
				// actually has to match the chrome: if these two disagree the header
				// overlaps the page, which is the bug being pinned.
				chromeHeight: (() => {
					const shell = document.querySelector('[data-app-shell]');
					return shell
						? parseFloat(getComputedStyle(shell).paddingTop)
						: undefined;
				})(),
				content: rect('[data-app-content]'),
				// A surface can declare that its chrome FLOATS over the page (see
				// `floating` on `SurfaceChrome`), and then the contract is a
				// different one: the page gets the whole viewport, the chrome is
				// drawn over it. Read off the shell, which is what decides.
				floating: !!document.querySelector('[data-app-shell-floating]'),
				// A surface can declare NO navbar at all (`NO_CHROME`), and then
				// its slot holds this handle instead: the absence is declared.
				noNavbar: !!document.querySelector('[data-app-no-navbar]'),
				viewportHeight: window.innerHeight,
				documentScrolls: doc.scrollHeight > doc.clientHeight,
			};
		});
	}

	/**
	 * What a descendant actually writes: `h-full` on something inside the page.
	 * Measured by putting one there, rather than by trusting that a computed
	 * height means what it looks like - the whole failure mode this guards
	 * against is a percentage that silently resolves against the wrong box.
	 */
	async function heightOfAFullHeightChild(page: Page) {
		return page.evaluate(() => {
			const region = document.querySelector('[data-app-content]');
			if (!region) return undefined;
			const probe = document.createElement('div');
			probe.className = 'h-full';
			region.appendChild(probe);
			const height = probe.getBoundingClientRect().height;
			probe.remove();
			return height;
		});
	}

	/**
	 * Make the page as tall as a test needs, rather than hoping a real page is.
	 * A PROBE, for the reason the last test in this file gives: how tall a page is
	 * is a fact about CONTENT, and every claim here is about the SHELL. The home
	 * page used to be tall enough by accident, and stopped being when a template
	 * replaced it with a short game menu, which is a legitimate thing for a
	 * descendant to do and should not be what these tests stand on.
	 */
	async function makeThePageTall(page: Page, regions = 3) {
		// After start-up, or the app replaces the prerendered page and the probe
		// with it.
		await waitForAppReady(page);
		await page.evaluate((regions) => {
			const region = document.querySelector('[data-app-content]')!;
			const probe = document.createElement('div');
			probe.dataset.testid = 'tall-probe';
			probe.style.height = `${region.getBoundingClientRect().height * regions}px`;
			region.appendChild(probe);
		}, regions);
	}

	test('the content region is exactly what the chrome leaves', async ({
		page,
	}) => {
		await openTheMeasuredPage(page);

		const {nav, content, viewportHeight} = await geometry(page);

		expect(nav, 'the navbar is the chrome being measured').toBeTruthy();
		expect(content, 'the layout renders a content region').toBeTruthy();

		// It starts where the chrome ends and finishes at the fold. Both halves
		// matter: the first says the chrome was not painted over, the second says
		// the page was not pushed under.
		expect(Math.round(content!.top)).toBe(Math.round(nav!.bottom));
		expect(Math.round(content!.bottom)).toBe(viewportHeight);

		// And that is what `h-full` inside it means. Before the shell this
		// resolved against nothing useful and apps reached for `h-screen`, which
		// is the viewport INCLUDING the chrome that is sitting above it.
		expect(await heightOfAFullHeightChild(page)).toBeCloseTo(
			content!.height,
			1,
		);
	});

	test('the navbar survives a page that out-scrolls what a sticky one could reach', async ({
		page,
	}) => {
		// A sticky element stays pinned only while its containing block is on
		// screen, and the shell is exactly `100dvh`, so a sticky navbar's travel is
		// `100dvh - var(--navbar-height)`. The trigger is therefore NOT "a long
		// page": it is a page taller than roughly two viewports, which a laptop
		// window at half height or a phone in landscape reaches on quite ordinary
		// pages. That is why the navbar is `fixed`.
		await page.setViewportSize({width: 1280, height: 348});
		await openTheMeasuredPage(page);
		await makeThePageTall(page);

		const {nav, viewportHeight} = await geometry(page);
		const maxScroll = await page.evaluate(() => {
			const doc = document.documentElement;
			return doc.scrollHeight - doc.clientHeight;
		});

		// THE PRECONDITION, asserted rather than assumed. If the page ever stops
		// scrolling this far (the probe above is what makes it), the assertion
		// below still passes while proving nothing, and the bug walks back in
		// silently. That is exactly how it got
		// in: the suite runs at 720 tall by default, where nothing comes close.
		expect(
			maxScroll,
			'the page has to out-scroll a sticky navbar, or this test proves nothing',
		).toBeGreaterThan(viewportHeight - nav!.height);

		await page.evaluate(() =>
			window.scrollTo(0, document.documentElement.scrollHeight),
		);

		// Still at the top of the viewport, at the very bottom of the document.
		await expect
			.poll(async () => Math.round((await geometry(page)).nav!.top), {
				message: 'the navbar is still pinned at the bottom of the scroll',
			})
			.toBe(0);
	});

	test('a durable-condition bar shrinks the page instead of pushing it down', async ({
		page,
	}) => {
		await openTheMeasuredPage(page);
		// EVERY offline test in this file waits for the app to be up FIRST, and it
		// is not politeness. Cutting the network while the boot is still using it
		// leaves the app permanently half-started, so no bar can ever appear and the
		// assertion below fails as though the shell were broken. See
		// waitForAppReady. This test happened to be safe by accident, because the
		// `geometry` call below is a round trip; the accident is now a statement.
		await waitForAppReady(page);
		const before = await geometry(page);

		// The offline bar is the honest trigger: `core/connection/offline.ts`
		// listens for the browser's own event, so this is the condition arriving
		// the way it arrives for a user, not a class toggled in a test.
		//
		// `page.context()` rather than the `context` fixture: e2e/fixtures/test.ts
		// builds its OWN context inside the `page` fixture, so the injected one
		// belongs to a different browser context and taking it offline leaves this
		// page perfectly online - which is how this test first failed.
		await page.context().setOffline(true);
		const banner = page.getByTestId('offline-banner');
		await expect(banner).toBeVisible();

		const after = await geometry(page);
		const bannerHeight = (await banner.boundingBox())!.height;

		// The page got SHORTER by the height of the bar, and its bottom did not
		// move: nothing went under the fold, which is the bug in one assertion.
		expect(Math.round(after.content!.bottom)).toBe(after.viewportHeight);
		expect(
			Math.abs(before.content!.height - after.content!.height - bannerHeight),
			'the region gives up exactly the bar, no more and no less',
		).toBeLessThanOrEqual(1);

		// The bar is chrome, so it sits below the navbar rather than over it, and
		// the navbar keeps its height (`[&>*]:shrink-0`).
		expect(Math.round(after.nav!.height)).toBe(Math.round(before.nav!.height));
		expect(Math.round(after.content!.top)).toBe(
			Math.round(after.nav!.bottom + bannerHeight),
		);

		// And `h-full` still means the region, which is now smaller.
		expect(await heightOfAFullHeightChild(page)).toBeCloseTo(
			after.content!.height,
			1,
		);

		await page.context().setOffline(false);
	});

	test('two live bars never cover each other', async ({page}) => {
		// THE BUG, which is invisible with one bar and total with two. Every bar
		// used to carry `sticky top-[var(--navbar-height)]`, meaning "pin me one
		// navbar from the top", which is only true for the FIRST bar. Two live
		// conditions pinned to the same offset, so a scroll of one bar's height put
		// the second exactly on top of the first, and the first was never seen
		// again. `AppShell` pins the group instead.
		await page.setViewportSize({width: 1280, height: 348});
		await openTheMeasuredPage(page);
		await waitForAppReady(page);

		await page.context().setOffline(true);
		const first = page.getByTestId('offline-banner');
		await expect(first).toBeVisible();

		// A SECOND BAR, as a sibling in the same group. Injected rather than
		// provoked: two real conditions at once needs a stale nonce cache alongside
		// a dead network, which is a long setup for a fact about layout, and the
		// claim here is about the POSITION a second bar occupies, not about which
		// condition put it there. Same reasoning as the `h-full` probe above.
		await page.evaluate(() => {
			const offline = document.querySelector('[data-testid="offline-banner"]')!;
			const probe = document.createElement('div');
			probe.dataset.testid = 'probe-bar';
			probe.style.height = '37px';
			probe.style.background = 'rebeccapurple';
			offline.after(probe);
		});
		const second = page.getByTestId('probe-bar');

		// The bars do not pin themselves. If this ever reads `sticky` again, the
		// offsets are back and so is the overlap.
		expect(
			await first.evaluate((el) => getComputedStyle(el).position),
			'a bar leaves pinning to the shell',
		).toBe('static');
		expect(
			await first.evaluate(
				(el) => getComputedStyle(el.parentElement!).position,
			),
			'and the group around them is what is pinned',
		).toBe('sticky');

		const tops = async () => {
			const a = (await first.boundingBox())!;
			const b = (await second.boundingBox())!;
			return {
				aTop: Math.round(a.y),
				aBottom: Math.round(a.y + a.height),
				bTop: Math.round(b.y),
			};
		};

		const atRest = await tops();
		expect(atRest.bTop, 'the second bar sits under the first').toBe(
			atRest.aBottom,
		);

		// Past the point where the old per-bar offsets collapsed onto each other.
		await page.evaluate(() => window.scrollTo(0, 120));
		await expect
			.poll(async () => (await tops()).bTop, {
				message: 'the second bar is still below the first, not on top of it',
			})
			.toBe((await tops()).aBottom);

		const scrolled = await tops();
		expect(
			scrolled.aTop,
			'the two never share a top, which is what the overlap looked like',
		).not.toBe(scrolled.bTop);

		await page.context().setOffline(false);
	});

	test('the bar group stays pinned for exactly one region-height of scroll', async ({
		page,
	}) => {
		// THE CONCESSION, pinned to a number so it cannot drift into something
		// worse unnoticed. The group's containing block is the shell's content box,
		// which runs from the navbar's bottom to the fold, so the group can be
		// pushed down by `viewport - navbar - group`, which IS the region's height.
		//
		// 348 tall because this is only reachable on a page whose content is more
		// than twice the region, and at an ordinary window nothing in this app is
		// (the tallest is 690 against a 1030 threshold at 600). A short window is
		// also the only place a user would meet it.
		await page.setViewportSize({width: 1280, height: 348});
		await openTheMeasuredPage(page);
		await waitForAppReady(page);
		await page.context().setOffline(true);
		await expect(page.getByTestId('offline-banner')).toBeVisible();
		await makeThePageTall(page);

		const groupTop = () =>
			page.evaluate(() =>
				Math.round(
					document
						.querySelector('[data-app-content]')!
						.previousElementSibling!.getBoundingClientRect().top,
				),
			);

		const {content, nav} = await geometry(page);
		const travel = Math.round(content!.height);
		const pinnedAt = Math.round(nav!.height);

		// THE PRECONDITION. If the page cannot out-scroll the travel there is
		// nothing to observe, and both assertions below pass while proving nothing.
		const maxScroll = await page.evaluate(() => {
			const doc = document.documentElement;
			return doc.scrollHeight - doc.clientHeight;
		});
		expect(
			maxScroll,
			'the page has to out-scroll the group, or this test proves nothing',
		).toBeGreaterThan(travel);

		await page.evaluate((y) => window.scrollTo(0, y), travel);
		await expect
			.poll(groupTop, {
				message: 'still pinned after exactly one region of scrolling',
			})
			.toBe(pinnedAt);

		await page.evaluate((y) => window.scrollTo(0, y), travel + 20);
		await expect
			.poll(groupTop, {
				message: 'and past it, it slides under the navbar rather than over it',
			})
			.toBe(pinnedAt - 20);

		await page.context().setOffline(false);
	});

	test('the chrome keeps its height when the viewport is genuinely too short for it', async ({
		page,
	}) => {
		// GENUINELY too short, which is the whole point and what this test used to
		// miss: at 220 the chrome is 85 and the region is a comfortable 135, so
		// nothing is under pressure and the old assertion (`height >= 0`, which a
		// DOMRect can never fail) passed on a case that never arose.
		//
		// 80 is below the chrome plus a bar (about 37), so the chrome cannot fit
		// however the space is divided, and `[&>*]:shrink-0` is finally
		// load-bearing. The viewport is a literal because it is the INPUT being
		// chosen; the chrome height it is compared against is read below.
		await page.setViewportSize({width: 1280, height: 80});
		await openTheMeasuredPage(page);
		await waitForAppReady(page);
		await page.context().setOffline(true);
		const bar = page.getByTestId('offline-banner');
		await expect(bar).toBeVisible();

		const after = await geometry(page);
		const barHeight = Math.round((await bar.boundingBox())!.height);

		// Something has to give, and it is the page rather than the chrome. A
		// squashed navbar is a broken navbar and an unreadable bar reports nothing,
		// while a region of zero is just a page that has to be scrolled to.
		// Read, not restated: whatever this app reserves, the chrome still occupies
		// it when the viewport cannot pay for it.
		expect(Math.round(after.nav!.height), 'the navbar keeps its height').toBe(
			Math.round(after.chromeHeight!),
		);
		expect(barHeight, 'and so does the bar').toBeGreaterThan(30);
		expect(
			Math.round(after.content!.height),
			'the region gives up everything rather than going negative',
		).toBe(0);

		// And the chrome that no longer fits is still reachable, because the
		// document scrolls. Without this the bar would be permanently half off
		// screen with no way to see the rest of it.
		expect(
			after.documentScrolls,
			'the overflowing chrome can still be scrolled to',
		).toBe(true);

		await page.context().setOffline(false);
	});

	test('a page taller than the region scrolls the WINDOW, not the region', async ({
		page,
	}) => {
		// The half of the contract that keeps ordinary pages ordinary. The shell
		// clamps the REGION, not the page: content taller than the region overflows
		// it and the window scrolls, which is what keeps native scroll restoration,
		// the mobile URL bar and pull-to-refresh working. The day the region becomes
		// a scroll container, all three go with it and nothing else here notices.
		//
		// MEASURED AGAINST A PROBE rather than against a real page, deliberately.
		// This used to assert that `/demo/`, `/transactions/` and `/explorer/` were
		// taller than the viewport, which is a fact about CONTENT: it depends on
		// whether a wallet is connected, on how many transactions exist, and on an
		// empty state nobody thought of as load-bearing. The claim here is about the
		// SHELL, so the height is supplied rather than hoped for.
		//
		// AFTER THE APP HAS STARTED, because a probe put into the prerendered page
		// is gone once the app takes the page over. This passed without the wait
		// only while the home page was tall enough to scroll with no probe at all.
		await page.setViewportSize({width: 1280, height: 600});
		await openTheMeasuredPage(page);
		await waitForAppReady(page);

		const before = await geometry(page);
		await page.evaluate((height) => {
			const probe = document.createElement('div');
			probe.dataset.testid = 'tall-probe';
			probe.style.height = `${height}px`;
			document.querySelector('[data-app-content]')!.appendChild(probe);
		}, before.content!.height * 3);

		const after = await geometry(page);
		expect(after.documentScrolls, 'the window is the scroller').toBe(true);
		expect(
			Math.round(after.content!.bottom),
			'and the region did not grow to fit: it is a height contract',
		).toBe(after.viewportHeight);

		await page.evaluate(() => window.scrollBy(0, 300));
		expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
		expect(
			await page.evaluate(
				() => document.querySelector('[data-app-content]')!.scrollTop,
			),
			'the region itself never scrolled, so scroll restoration still applies',
		).toBe(0);
	});

	test('every inherited route renders into the region', async ({page}) => {
		// A smoke pass over the routes a descendant inherits. It asserts only what
		// is true regardless of app state, because that is the lesson from the test
		// above: a route-level check that depends on how much content happens to be
		// there is a flake waiting for an empty wallet.
		await page.setViewportSize({width: 1280, height: 600});

		for (const path of SMOKE_ROUTES) {
			await page.goto(path);
			const {content, nav, viewportHeight, floating, noNavbar} =
				await geometry(page);

			expect(content, `${path} renders into the region`).toBeTruthy();
			if (floating) {
				// A surface that declared floating chrome gets the whole viewport,
				// and the chrome is drawn over it. Still exactly one navbar, still on
				// screen: floating moves who pays for the space, not whether the
				// chrome is there.
				expect(Math.round(content!.top), `${path} starts at the top`).toBe(0);
				if (noNavbar) {
					// UNLESS IT DECLARED NONE (`NO_CHROME`): a surface that is its own
					// frame, with nothing in the navbar's slot but the handle that
					// says so. None drawn, then, and the page still the whole viewport.
					expect(nav, `${path} declared no navbar`).toBeUndefined();
				} else {
					expect(nav, `${path} still has its navbar`).toBeTruthy();
				}
			} else {
				// `>=` rather than `===`: a route may raise a bar of its own (the RPC
				// one is gated to non-home routes), which pushes the region further
				// down. What must hold everywhere is that the region never starts
				// ABOVE the chrome, i.e. never paints over it.
				expect(
					Math.round(content!.top),
					`${path} starts below the chrome`,
				).toBeGreaterThanOrEqual(Math.round(nav!.bottom));
			}
			expect(Math.round(content!.bottom), `${path} ends at the fold`).toBe(
				viewportHeight,
			);
		}
	});
});
