import {readFileSync} from 'node:fs';
import {test, expect, type Page} from '@playwright/test';
import {serveBuild, type BuildHost} from '../build-host';

/**
 * A PAGE OPENED BY AN ADDRESS WITH A QUERY WORKS OFFLINE: a link of ours
 * (`/?ref=...`), or the app's own `globalQueryParams`. The worker looked it up
 * with its query, the precache holds it without one, and a reload with no
 * connection showed "Could Not fetch" though every file was cached.
 */
const QUERY = '?some=query';
const VERSION: string = JSON.parse(
	readFileSync('build/_app/version.json', 'utf8'),
).version;

let host: BuildHost | undefined;
test.afterEach(() => host?.stop());

/** The state of the page's worker and of the one waiting to replace it. */
const workers = (page: Page) =>
	page
		.evaluate(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			return [registration?.active?.state, registration?.waiting?.state];
		})
		.catch(() => []); // the page is being replaced
const expectWorker = (page: Page) =>
	expect
		.poll(async () => (await workers(page))[0], {timeout: 20_000})
		.toBe('activated');
/** The addresses in the worker's caches. */
const cached = (page: Page) =>
	page.evaluate(async () => {
		const urls: string[] = [];
		for (const name of await caches.keys()) {
			const keys = await (await caches.open(name)).keys();
			urls.push(...keys.map(({url}) => url));
		}
		return urls;
	});
/** The app runs, not only its page: `+layout.ts` leaves this handle. */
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

for (const [where, base] of [
	['at the root', ''],
	['under a path, as on an IPFS gateway', 'ipfs/bafytemplatesveltecid/'],
]) {
	test(`opened with a query, the app reloads with the host gone: ${where}`, async ({
		page,
	}) => {
		host = await serveBuild({
			rename: (path) =>
				path.startsWith(`/${base}`) ? path.slice(base.length) : '/outside',
		});
		await page.goto(host.url + base + QUERY);
		await expectWorker(page);

		await host.stop();
		await page.reload();
		await expectStarted(page);
		expect(new URL(page.url()).search).toBe(QUERY);

		// and by a link it was never opened with
		await page.goto(`${host.url}${base}?another=one`);
		await expectStarted(page);
		expect(new URL(page.url()).search).toBe('?another=one');
	});
}

test('opened with a query, the page is refreshed as without one, and not copied', async ({
	page,
}) => {
	let edition = 1;
	host = await serveBuild({
		rewrite: (text, path) =>
			path.endsWith('/')
				? text.replace(
						'<head>',
						`<head><meta name="edition" content="${edition}">`,
					)
				: text,
	});
	const shown = async (query: string) => {
		await page.goto(host!.url + query);
		await expectStarted(page);
		expect(new URL(page.url()).search).toBe(query);
		return page.locator('meta[name=edition]').getAttribute('content');
	};
	await shown('');
	await expectWorker(page);

	// the same version, its page changed: shown from the cache, then refreshed
	edition = 2;
	let n = 0;
	await expect.poll(() => shown(`?n=${++n}`), {timeout: 20_000}).toBe('2');
	expect(await shown('')).toBe('2');
	expect((await cached(page)).filter((url) => /\?n=\d+$/.test(url))).toEqual(
		[],
	);
});

/**
 * WHILE AN UPDATE WAITS, the page is the one the running worker holds, though
 * every cache is searched, the next version's too. Once the update has taken
 * over, it is the new one, and stays so: on a host that lets the browser keep a
 * page, the one before is still held under this query, and must not be stored
 * over the new one.
 */
test('opened with a query, a page follows its worker through an update', async ({
	page,
	context,
}) => {
	test.slow(); // the app is installed twice
	const NEXT = `${VERSION}-next`;
	let published = VERSION;
	host = await serveBuild({
		keepPages: true,
		rewrite: (text) => text.replaceAll(VERSION, published),
	});
	const shown = (page: Page) =>
		page.evaluate(
			() =>
				document.documentElement.innerHTML.match(
					/__sveltekit_\w+\s*=\s*\{[^}]*?\bversion:\s*"([^"]*)"/,
				)?.[1],
		);

	await page.goto(host.url + QUERY);
	await expectWorker(page);
	// by another query until the end: to reload this one would renew the page the
	// browser holds under it
	const meanwhile = `${host.url}?until=updated`;
	// a second tab, or the next page opened would let the update take over
	const other = await context.newPage();
	await other.goto(meanwhile);
	await expectStarted(other);

	published = NEXT;
	await page.evaluate(async () => {
		await (await navigator.serviceWorker.getRegistration())!.update();
	});
	await expect
		.poll(async () => (await workers(page))[1], {timeout: 20_000})
		.toBe('installed');
	await page.goto(meanwhile);
	await expectStarted(page);
	expect(await shown(page)).toBe(VERSION);

	await other.close();
	// The update takes over as a page is opened with no other left, answered with
	// one that loads again at once, which may cut the first off. Again if need
	// be: the browser may not have let go of the closed tab yet.
	await expect
		.poll(
			async () => {
				await page.goto(meanwhile).catch(() => {});
				return (await workers(page)).join();
			},
			{timeout: 20_000},
		)
		.toBe('activated,'); // and none waiting
	await expectStarted(page);

	await page.goto(host.url + QUERY);
	await expectStarted(page);
	await page.waitForTimeout(1_000); // the refresh behind it
	await host.stop();
	await page.goto(host.url + QUERY);
	await expectStarted(page);
	expect(await shown(page)).toBe(NEXT);
	expect(new URL(page.url()).search).toBe(QUERY);
});
