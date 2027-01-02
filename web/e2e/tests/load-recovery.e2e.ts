import {readFileSync} from 'node:fs';
import {test, expect, type Page} from '@playwright/test';
import {isOfAnotherVersion} from '../../src/service-worker/fill-precache';
import {serveBuild, type BuildHost} from '../build-host';

/**
 * A PAGE WHOSE FILES DID NOT ALL ARRIVE STARTS AGAIN BY ITSELF: the inline script
 * of `src/app.html`.
 *
 * WHY. For the first seconds after a publish a host may serve the new page while
 * some of its new files still answer 404. Measured on Cloudflare Pages on
 * 2027-01-01, from one city: in 7 publishes of 9, for up to about 3 s, with the
 * page before it still served to some requests for up to 8 s. Any host that
 * spreads files over many servers can do the same, an IPFS gateway included. One
 * missing module stops the app for good: SvelteKit's inline `import()` has no
 * `catch`, and a second `import()` of a module that failed is refused without a
 * request (Chromium 151, Firefox 153, WebKit 26.5; Chrome asks again from 156 on). Only a new load helps, so the
 * script does not import again.
 *
 * WHAT IT DOES
 * - It notices: a file the page names fails (a `<link>`'s error), or an `import()`
 *   does (a rejection nobody took), before the app is up.
 * - It asks for the page and every file it names again, past the browser's cache,
 *   with growing pauses, about two minutes in all. The page too: it may be the one
 *   that is out of date. A script answered with an HTML page counts as missing.
 * - Once all have answered twice in a row, it reloads. ONCE AT MOST: a load that is
 *   itself a reload only shows a line and a button. The browser says which it is, so
 *   nothing is stored and it cannot loop.
 * - A host that never answers fails nothing. After 30 s the line shows, with no
 *   reload, since the connection may only be slow; it goes if the app starts. (Not
 *   in Firefox when it is a stylesheet: nothing shows until the host gives up.)
 * - It leaves alone an app that is up in part and was clicked: the line, no reload.
 *
 * An app that does not need it sets `PUBLIC_LOAD_RECOVERY=false` (`web/.env`).
 *
 * A page that loads makes no request for it. In `vite dev` it does nothing: the
 * page names no built file.
 */

// The worker holds the app's files, and would answer for the host.
// A trace counts as the player's own use of the page (`navigator.userActivation`),
// and the script does not reload an app in use.
test.use({serviceWorkers: 'block', trace: 'off'});

const INDEX = readFileSync('build/index.html', 'utf8');
const named = (pattern: RegExp) => INDEX.match(pattern)![0];
const APP = named(/entry\/app\.[\w-]+\.js/);
const STYLE = named(/assets\/[\w.-]+\.css/);
const PAGE = named(/nodes\/(?!0\.)\d+\.[\w-]+\.js/);

let host: BuildHost | undefined;
const SWITCH = /data-load-recovery="(true|false)"/;
/** The build, with the script on whatever the app chose (`PUBLIC_LOAD_RECOVERY`). */
const serve = async (
	options: Parameters<typeof serveBuild>[0],
	recovery = true,
) => {
	host = await serveBuild({
		...options,
		rewrite: (text, ...asked) =>
			(options?.rewrite?.(text, ...asked) ?? text).replace(
				SWITCH,
				`data-load-recovery="${recovery}"`,
			),
	});
	return host.url;
};
test.afterEach(() => host?.stop());

const asked = (file: string) =>
	host!.requested.filter((path) => path.endsWith(file)).length;
const line = (page: Page) => page.locator('#load-failed');
/** `+error.svelte`, by its way out. */
const errorPage = (page: Page) => page.getByRole('link', {name: 'Go Home'});
/** `+layout.ts` leaves this handle when the app runs. */
const expectStarted = (page: Page) =>
	expect
		.poll(
			() =>
				page
					.evaluate(() => !!(globalThis as any).serviceWorker)
					.catch(() => false),
			{timeout: 20_000},
		)
		.toBe(true);
/** Count the documents the page loads. */
function countLoads(page: Page) {
	const loads = {count: 0};
	page.on('request', (request) => {
		if (request.isNavigationRequest()) loads.count++;
	});
	return loads;
}

for (const [what, file] of [
	['the entry', named(/entry\/start\.[\w-]+\.js/)],
	['the app', APP],
	['a shared chunk', named(/chunks\/[\w-]+\.js/)],
	['the layout', named(/nodes\/0\.[\w-]+\.js/)],
	['the page', PAGE],
	['a stylesheet', STYLE],
]) {
	test(`the app starts when ${what} was missing for a moment`, async ({
		page,
	}) => {
		let refusals = 0;
		const url = await serve({
			refuse: (path) => path.endsWith(file) && refusals++ < 2,
		});
		const loads = countLoads(page);
		await page.goto(url);
		await expect.poll(() => loads.count, {timeout: 20_000}).toBe(2);
		await expectStarted(page);
		await expect(errorPage(page)).toHaveCount(0);
		await expect(line(page)).toHaveCount(0);
		await page.waitForTimeout(1_500);
		expect(loads.count).toBe(2);
	});
}

// Chrome from 156 on asks again for a module whose preload failed, the others do
// not: one load or two, and the app whole either way.
test('a file missing once leaves no line, and no load too many', async ({
	page,
}) => {
	let refusals = 0;
	const url = await serve({
		refuse: (path) => path.endsWith(APP) && refusals++ < 1,
	});
	const loads = countLoads(page);
	await page.goto(url);
	await expectStarted(page);
	const needed = loads.count;
	expect(needed).toBeLessThanOrEqual(2);
	await page.waitForTimeout(4_000);
	expect(loads.count).toBe(needed);
	await expect(line(page)).toHaveCount(0);
});

test('a page that is itself out of date is replaced', async ({page}) => {
	// the first page names a file that is gone for good, the next ones do not
	let pages = 0;
	const url = await serve({
		rewrite: (text, path) =>
			path === '/' && pages++ === 0
				? text.replaceAll(APP, 'entry/app.GONE.js')
				: text,
	});
	await page.goto(url);
	await expectStarted(page);
});

for (const [what, file] of [
	['the app', APP],
	['the page', PAGE],
])
	test(`${what} answered with an HTML page is missing`, async ({
		page,
		browserName,
	}) => {
		test.skip(
			browserName === 'webkit' && file === PAGE,
			"WebKit 26.5 reports nothing: SvelteKit's error page stays, with its button",
		);
		let answers = 0;
		const url = await serve({
			rename: (path) =>
				path.endsWith(file) && answers++ < 2 ? '/index.html' : path,
		});
		const loads = countLoads(page);
		await page.goto(url);
		await expect.poll(() => loads.count, {timeout: 20_000}).toBe(2);
		await expectStarted(page);
		await expect(errorPage(page)).toHaveCount(0);
	});

test('a page that loads asks for nothing twice', async ({page}) => {
	const url = await serve({});
	await page.goto(url);
	await expectStarted(page);
	await page.waitForTimeout(3_000);
	expect(asked(APP)).toBe(1);
	expect(host!.requested.filter((path) => path === '/')).toHaveLength(1);
	await expect(line(page)).toHaveCount(0);
});

test('an app may turn it off', async ({page}) => {
	expect(INDEX).toMatch(SWITCH);
	const url = await serve({refuse: (path) => path.endsWith(APP)}, false);
	const loads = countLoads(page);
	await page.goto(url);
	await page.waitForTimeout(4_000);
	expect(host!.requested.filter((path) => path === '/')).toHaveLength(1);
	expect(loads.count).toBe(1);
	await expect(line(page)).toHaveCount(0);
});

// A stylesheet, so that the app is up and the 30 s of a silent host do not count.
test('a file missing for good ends in a line and a button, with no reload', async ({
	page,
}) => {
	await page.setViewportSize({width: 320, height: 640});
	await page.clock.install();
	// the installed clock's `performance` has no entries
	await page.addInitScript(() => {
		performance.getEntriesByType = () => [{type: 'navigate'}] as any;
	});
	const url = await serve({refuse: (path) => path.endsWith(STYLE)});
	const loads = countLoads(page);
	await page.goto(url);
	// the page's own, and the nine of the script, each let through before the
	// clock goes on
	for (let second = 0; second < 300; second++) {
		await page.clock.runFor(1_000);
		await page.evaluate(() => fetch(location.href));
	}
	await expect(line(page)).toBeVisible();
	expect(asked(STYLE)).toBe(10);
	expect(loads.count).toBe(1);
	const box = (await line(page).boundingBox())!;
	expect(box.x).toBeGreaterThanOrEqual(0);
	expect(box.x + box.width).toBeLessThanOrEqual(320);
});

test('a file that fails again after the reload does not loop', async ({
	page,
}) => {
	// there whenever the script asks, missing whenever the page does
	let gone = true;
	const url = await serve({
		refuse: (path, _, byFetch) => gone && !byFetch && path.endsWith(APP),
	});
	const loads = countLoads(page);
	await page.goto(url);
	await expect(line(page)).toBeVisible({timeout: 20_000});
	await page.waitForTimeout(3_000);
	expect(loads.count).toBe(2);

	// the button is the player's: it loads again, as often as they ask
	await line(page).getByRole('button').click();
	await expect.poll(() => loads.count).toBe(3);
	await expect(line(page)).toBeVisible();
	gone = false;
	await line(page).getByRole('button').click();
	await expectStarted(page);
	await expect(line(page)).toHaveCount(0);
});

test('a host that never answers: the line after 30 s, gone if the app starts', async ({
	page,
}) => {
	await page.clock.install();
	const url = await serve({});
	let answer = () => {};
	const answered = new Promise<void>((resolve) => (answer = resolve));
	await page.route(`**/${APP}`, async (route) => {
		await answered;
		await route.continue();
	});
	const loads = countLoads(page);
	await page.goto(url, {waitUntil: 'commit'});
	await expect(page.locator('#app-loader')).toBeAttached();
	await page.clock.runFor(25_000);
	await expect(line(page)).toHaveCount(0);
	await page.clock.runFor(6_000);
	await expect(line(page)).toBeVisible();
	answer();
	await expectStarted(page);
	await page.clock.runFor(2_000);
	await expect(line(page)).toHaveCount(0);
	expect(loads.count).toBe(1);
});

test('a stylesheet that never answers does not keep the page blank', async ({
	page,
	browserName,
}) => {
	test.skip(
		browserName === 'firefox',
		'Firefox 153 goes on waiting for a stylesheet that left the page',
	);
	await page.clock.install();
	const url = await serve({});
	let give = () => {};
	const given = new Promise<void>((resolve) => (give = resolve));
	await page.route(`**/${STYLE}`, async (route) => {
		if (route.request().resourceType() === 'fetch') return route.continue();
		await given;
		await route.abort();
	});
	const loads = countLoads(page);
	await page.goto(url, {waitUntil: 'commit'});
	await expect(page.locator('link[rel=stylesheet]').first()).toBeAttached();
	await page.clock.runFor(31_000);
	await expectStarted(page);
	expect(loads.count).toBe(1);

	// the host gives up on it: missing, then, though the app is up
	await page.clock.runFor(1_000);
	await expect(line(page)).toHaveCount(0);
	give();
	await expect
		.poll(async () => {
			await page.clock.runFor(1_000);
			return line(page).count();
		})
		.toBe(1);
});

test('an app that is up in part and in use is not reloaded', async ({page}) => {
	let gone = true;
	const url = await serve({refuse: (path) => gone && path.endsWith(PAGE)});
	const loads = countLoads(page);
	await page.goto(url);
	await expect(errorPage(page)).toBeVisible();
	await page.locator('h1').first().click();
	gone = false;
	await expect(line(page)).toBeVisible({timeout: 20_000});
	expect(loads.count).toBe(1);
});

test("a stylesheet of the project's own, missing, is not the app's", async ({
	page,
}) => {
	const url = await serve({
		rewrite: (text, path) =>
			path === '/'
				? text.replace(
						'</head>',
						'<link rel="stylesheet" href="./own.css"></head>',
					)
				: text,
	});
	const loads = countLoads(page);
	await page.goto(url);
	await expectStarted(page);
	await page.waitForTimeout(3_000);
	expect(loads.count).toBe(1);
	await expect(line(page)).toHaveCount(0);
});

test('under a path gateway, too', async ({page}) => {
	let refusals = 0;
	const url = await serve({
		rename: (path) => path.replace('/ipfs/bafy', ''),
		refuse: (path) => path.endsWith(APP) && refusals++ < 2,
	});
	await page.goto(`${url}ipfs/bafy/`);
	await expectStarted(page);
	expect(
		host!.requested.filter((path) => !path.startsWith('/ipfs/bafy/')),
	).toEqual([]);
});

for (const message of [
	'a wallet said no',
	'Failed to fetch dynamically imported module: chrome-extension://a/b.js',
])
	test(`a rejection that is not the app's does not count: ${message}`, async ({
		page,
	}) => {
		const url = await serve({});
		let answer = () => {};
		const answered = new Promise<void>((resolve) => (answer = resolve));
		await page.route(`**/${APP}`, async (route) => {
			await answered;
			await route.continue();
		});
		const loads = countLoads(page);
		await page.goto(url, {waitUntil: 'commit'});
		await expect(page.locator('#app-loader')).toBeAttached();
		await page.evaluate(
			(said) => void Promise.reject(new Error(said)),
			message,
		);
		await page.waitForTimeout(3_000);
		expect(host!.requested.filter((path) => path === '/')).toHaveLength(1);
		answer();
		await expectStarted(page);
		expect(loads.count).toBe(1);
	});

/**
 * AN OLD TAB, whose lazy files went with a publish. SvelteKit does this one: a
 * route it cannot load makes it read `_app/version.json`, and another version
 * there makes the navigation a full load. Held here since nothing else would say
 * if it stopped. The error page is the one page every app of the tree has beside
 * its home.
 */
test('a tab open since before a publish still navigates', async ({page}) => {
	// what the publish renamed: the home's module, and the app, which names it
	const HOME = PAGE;
	const renamed = [HOME, APP].map(
		(file) => [file, file.replace(/\.[\w-]+\.js$/, '.PUBLISHED.js')] as const,
	);
	let published = false;
	const url = await serve({
		fallback: true,
		refuse: (path) => published && path.endsWith(HOME),
		rename: (path) =>
			renamed.reduce((name, [old, now]) => name.replace(now, old), path),
		rewrite: (text) =>
			published
				? renamed.reduce((all, [old, now]) => all.replaceAll(old, now), text)
				: text,
	});
	await page.route('**/_app/version.json', (route) =>
		published ? route.fulfill({json: {version: 'next'}}) : route.continue(),
	);
	await page.goto(`${url}not-a-page/`);
	await expectStarted(page);
	const home = errorPage(page);
	await expect(home).toBeVisible();
	test.skip(
		asked(HOME) > 0,
		'one route serves every page of this app, so the tab has the home already',
	);
	const loads = countLoads(page);
	published = true;
	await home.click();
	await expect(page).toHaveURL(url);
	await expectStarted(page);
	await expect(errorPage(page)).toHaveCount(0);
	expect(loads.count).toBe(1);
});

test.describe('with the worker', () => {
	test.use({serviceWorkers: 'allow'});

	test('it does not keep a page of another version', async ({page}) => {
		const {version} = JSON.parse(
			readFileSync('build/_app/version.json', 'utf8'),
		);
		expect(isOfAnotherVersion(INDEX, version)).toBe(false);
		expect(
			isOfAnotherVersion(INDEX, 'another'),
			"the page's version is still read",
		).toBe(true);
		let old = 0;
		const url = await serve({
			rewrite: (text, path, byWorker) => {
				if (path !== '/' || !byWorker || old > 0) return text;
				old++;
				return text.replace(`version: "${version}"`, 'version: "before"');
			},
		});
		const state = () =>
			page.evaluate(async () => {
				const registration = await navigator.serviceWorker.getRegistration();
				const names = await caches.keys();
				return {active: !!registration?.active, caches: names.length};
			});
		await page.goto(url);
		await expect.poll(() => old, {timeout: 20_000}).toBe(1);
		await expect
			.poll(state, {timeout: 20_000})
			.toEqual({active: false, caches: 0});
		// the next load installs it
		await page.reload();
		await expect
			.poll(state, {timeout: 20_000})
			.toEqual({active: true, caches: 1});
	});
});
