import {createServer, type Server} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import type {AddressInfo} from 'node:net';
import {extname, join, normalize} from 'node:path';
import {test, expect, type Page} from '@playwright/test';
import {splitPrecache} from '../../src/service-worker/precache';

/**
 * THE WORKER INSTALLS ON A HOST THAT DOES NOT SERVE EVERY FILE OF THE BUILD.
 *
 * Cloudflare Pages and Netlify read `_redirects` and `_headers` themselves and
 * answer 404 for their URLs. The worker precached `_redirects`, one failed file
 * fails an install, and the browser then drops the registration: no offline
 * use and no notifications on every site published there, while each host these
 * suites run on serves the file and saw nothing.
 *
 * The host is a small server of this file's own, over the same `build`, on a
 * port the system picks: no port to declare, and each test says what it refuses.
 */
const BUILD = 'build';
const TYPES: Record<string, string> = {
	'.html': 'text/html',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.webmanifest': 'application/manifest+json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
};

let server: Server | undefined;
const requested: string[] = [];

/** `byWorker`: asked for by the worker's install, not by the page. */
async function hostRefusing(
	refused: (path: string, byWorker: boolean) => boolean,
) {
	requested.length = 0;
	server = createServer(async (request, response) => {
		const path = decodeURIComponent(
			new URL(request.url ?? '/', 'http://host').pathname,
		);
		const byWorker = !!request.headers.referer?.endsWith('/service-worker.js');
		requested.push(path);
		try {
			if (refused(path, byWorker)) throw new Error('refused');
			let file = join(BUILD, normalize(path));
			if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
			const body = await readFile(file);
			response.writeHead(200, {
				'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
			});
			response.end(body);
		} catch {
			response.writeHead(404, {'Content-Type': 'text/plain'});
			response.end('Not found');
		}
	});
	await new Promise<void>((resolve) =>
		server!.listen(0, '127.0.0.1', () => resolve()),
	);
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

test.afterEach(async () => {
	server?.closeAllConnections();
	await new Promise((resolve) => (server ? server.close(resolve) : resolve(0)));
	server = undefined;
});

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
	expect(requested).not.toContain('/_redirects');
	expect(requested).not.toContain('/_headers');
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
