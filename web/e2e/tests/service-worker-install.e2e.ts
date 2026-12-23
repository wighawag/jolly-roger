import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {test, expect, type Page} from '@playwright/test';
import {isPrecached, splitPrecache} from '../../src/service-worker/precache';
import {serveBuild, type BuildHost} from '../build-host';

/**
 * THE WORKER INSTALLS ON A HOST THAT DOES NOT SERVE EVERY FILE OF THE BUILD.
 *
 * Cloudflare Pages and Netlify read `_redirects` and `_headers` themselves and
 * answer 404 for their URLs. The worker precached `_redirects`, one failed file
 * fails an install, and the browser then drops the registration: no offline
 * use and no notifications on every site published there, while each host these
 * suites run on serves the file and saw nothing.
 *
 * The host here is `../build-host.ts`: each test says what it refuses.
 */
/** The client's output, as it was when the worker was built. */
const CLIENT = '.svelte-kit/output/client';

let host: BuildHost | undefined;
const hostRefusing = async (
	refuse: (path: string, byWorker: boolean) => boolean,
) => {
	host = await serveBuild({refuse});
	return host.url;
};
test.afterEach(() => host?.stop());

/** The state of the app's worker, `none` when the browser holds no registration. */
function workerState(page: Page): Promise<string> {
	return page.evaluate(async () => {
		const registration = await navigator.serviceWorker.getRegistration();
		const worker =
			registration?.active ?? registration?.waiting ?? registration?.installing;
		return worker?.state ?? 'none';
	});
}

test('the worker activates where the host keeps `_redirects` and `_headers` to itself', async ({
	page,
}) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	const url = await hostRefusing((path) =>
		['/_redirects', '/_headers'].includes(path),
	);
	await page.goto(url);
	await expect
		.poll(() => workerState(page), {timeout: 20_000})
		.toBe('activated');
	// not tolerated: never asked for
	expect(host!.requested).not.toContain('/_redirects');
	expect(host!.requested).not.toContain('/_headers');
	expect(errors).toEqual([]);
});

test('the worker activates without a static file the host refuses', async ({
	page,
}) => {
	test.skip(
		splitPrecache(['icon.png', 'icon.svg']).required.length > 0,
		'this app says it does not work without its icon',
	);
	// the app's icon, a png or an svg down the tree
	let refused = 0;
	const url = await hostRefusing((path, byWorker) => {
		const refuse = byWorker && /^\/icon\.(png|svg)$/.test(path);
		if (refuse) refused++;
		return refuse;
	});
	await page.goto(url);
	await expect
		.poll(() => workerState(page), {timeout: 20_000})
		.toBe('activated');
	expect(refused, 'the worker should have asked for it').toBeGreaterThan(0);
});

test('the worker holds every file of the app, so it opens with the host gone', async ({
	page,
}) => {
	const url = await hostRefusing(() => false);
	await page.goto(url);
	await expect
		.poll(() => workerState(page), {timeout: 20_000})
		.toBe('activated');

	// Read off the build's output, not off any list: SvelteKit's have no web
	// worker, and no static file written during the build, so a project that has
	// some is where this one catches it. `CLIENT` rather than `build/`, which a
	// step after the build may add to (a search index), when the worker is made.
	const emitted = (
		await readdir(CLIENT, {recursive: true, withFileTypes: true})
	)
		.filter((entry) => entry.isFile())
		.map((entry) =>
			join(entry.parentPath, entry.name)
				.replaceAll('\\', '/')
				.slice(CLIENT.length + 1),
		)
		.filter(
			(path) =>
				// not what the worker leaves out on purpose, nor the build's own
				isPrecached(path) &&
				!path.startsWith('.vite/') &&
				!/\.(js|css)\.map$/.test(path) &&
				!['service-worker.js', '_app/version.json'].includes(path),
		);
	expect(emitted.length).toBeGreaterThan(0);
	const missing = await page.evaluate(
		async ({files, base}) => {
			const held = await Promise.all(
				files.map((file) => caches.match(new URL(file, base).href)),
			);
			return files.filter((_, i) => !held[i]);
		},
		{files: emitted, base: url},
	);
	expect(missing).toEqual([]);

	await host!.stop();
	// what the page asks for and does not get, though the worker holds it
	const failed: string[] = [];
	page.on('response', (response) => {
		const path = decodeURI(new URL(response.url()).pathname).slice(1);
		if (
			response.url().startsWith(url) &&
			response.status() >= 400 &&
			emitted.includes(path)
		) {
			failed.push(path);
		}
	});
	await page.reload();
	// the app runs, not only its page: `+layout.ts` leaves this handle
	await expect
		.poll(() => page.evaluate(() => !!(globalThis as any).serviceWorker))
		.toBe(true);
	// and has asked for what it draws
	await page.waitForTimeout(1_000);
	expect(failed).toEqual([]);
});

test('a dropped registration raises no error in the page', async ({page}) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	// a page of the app: without it the install must fail, and does
	let refused = 0;
	const url = await hostRefusing((path, byWorker) => {
		const refuse = byWorker && path === '/';
		if (refuse) refused++;
		return refuse;
	});
	await page.goto(url);
	await expect.poll(() => refused, {timeout: 20_000}).toBeGreaterThan(0);
	await expect.poll(() => workerState(page), {timeout: 20_000}).toBe('none');
	await page.evaluate(() =>
		document.dispatchEvent(new Event('visibilitychange')),
	);
	await page.waitForTimeout(500);
	expect(errors).toEqual([]);
});
