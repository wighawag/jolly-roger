// How the worker fills its cache on install (src/service-worker/fill-precache.ts):
// what the app cannot run without is all there or the install fails; a static
// file the host will not serve is left out.
import {describe, expect, it, vi} from 'vitest';
import {
	fillPrecache,
	isOfAnotherVersion,
} from '../../src/service-worker/fill-precache';

function harness(
	answers: Record<string, number | Error>,
	existing: string[] = [],
	deleteFails = false,
	bodies: Record<string, string> = {},
) {
	const stored: string[] = [];
	const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
		const answer = answers[url] ?? 200;
		if (answer instanceof Error) throw answer;
		return new Response(bodies[url] ?? url, {status: answer});
	});
	const cache = {
		// as the browser's: nothing is stored unless every answer is a success
		addAll: async (urls: string[]) => {
			const responses = await Promise.all(urls.map((url) => fetch(url)));
			if (responses.some((response) => !response.ok)) {
				throw new TypeError('Request failed');
			}
			stored.push(...urls);
		},
		put: async (url: string) => void stored.push(url),
	};
	const names = new Set(existing);
	const caches = {
		has: async (name: string) => names.has(name),
		open: async (name: string) => {
			names.add(name);
			return cache;
		},
		delete: async (name: string) => {
			if (deleteFails) throw new Error('storage gone');
			return names.delete(name);
		},
	};
	const leftOut = vi.fn();
	const fill = () =>
		fillPrecache({
			caches,
			name: 'cache-2',
			fetch,
			required: ['/app.js'],
			pages: ['/'],
			version: 'v2',
			files: ['/icon.png', '/art.webp'],
			leftOut,
		});
	return {fill, fetch, stored, leftOut, names};
}

describe('fillPrecache', () => {
	it('stores everything a host serves', async () => {
		const {fill, stored, leftOut} = harness({});
		await fill();
		expect(stored.sort()).toEqual(['/', '/app.js', '/art.webp', '/icon.png']);
		expect(leftOut).not.toHaveBeenCalled();
	});

	it.each([403, 404, 410])(
		'installs without a static file the host answers %i for, and says which',
		async (status) => {
			const {fill, stored, leftOut} = harness({'/icon.png': status});
			await fill();
			expect(stored.sort()).toEqual(['/', '/app.js', '/art.webp']);
			expect(leftOut).toHaveBeenCalledExactlyOnceWith('/icon.png', status);
		},
	);

	it.each([429, 500, 503])(
		'fails on a static file answered %i: that is likely to pass',
		async (status) => {
			const {fill} = harness({'/icon.png': status});
			await expect(fill()).rejects.toThrow(`/icon.png: HTTP ${status}`);
		},
	);

	it('fails on a static file the network lost', async () => {
		const {fill} = harness({'/icon.png': new TypeError('Failed to fetch')});
		await expect(fill()).rejects.toThrow('Failed to fetch');
	});

	it('leaves no cache behind when it fails, and touches no other', async () => {
		const {fill, names} = harness({'/icon.png': 503}, ['cache-1']);
		await expect(fill()).rejects.toThrow();
		expect([...names]).toEqual(['cache-1']);
	});

	it("keeps a cache that was there before: it may be the active worker's", async () => {
		const {fill, names} = harness({'/icon.png': 503}, ['cache-2']);
		await expect(fill()).rejects.toThrow();
		expect([...names]).toEqual(['cache-2']);
	});

	it('reports why it failed, whatever becomes of the cache', async () => {
		const {fill} = harness({'/icon.png': 503}, [], true);
		await expect(fill()).rejects.toThrow('/icon.png: HTTP 503');
	});

	it('fails on any file the app is made of, missing or not', async () => {
		for (const status of [404, 500]) {
			const {fill} = harness({'/app.js': status});
			await expect(fill()).rejects.toThrow('Request failed');
		}
	});

	it("asks the host for a page, not the browser's cache", async () => {
		const {fill, fetch} = harness({});
		await fill();
		expect(fetch).toHaveBeenCalledWith('/', {cache: 'no-cache'});
	});

	it('fails on a page the host does not serve', async () => {
		const {fill} = harness({'/': 404});
		await expect(fill()).rejects.toThrow('/: HTTP 404');
	});

	it('fails on a page of another version, and leaves no cache behind', async () => {
		const page = (version: string) =>
			`<script>{ __sveltekit_1a2b = { base: "", version: "${version}" }; }</script>`;
		const old = harness({}, ['cache-1'], false, {'/': page('v1')});
		await expect(old.fill()).rejects.toThrow('not a page of version v2');
		expect([...old.names]).toEqual(['cache-1']);

		const current = harness({}, [], false, {'/': page('v2')});
		await current.fill();
		expect(current.stored).toContain('/');
	});
});

describe('isOfAnotherVersion', () => {
	const named = (version: string) =>
		`__sveltekit_1a2b = { base: new URL(".", location).pathname, version: ${JSON.stringify(version)} };`;

	it('is false for what names no version', () => {
		expect(isOfAnotherVersion('<rss version="2.0"></rss>', 'v2')).toBe(false);
	});
	it('takes any version, quotes included', () => {
		expect(isOfAnotherVersion(named('the "big" one'), 'the "big" one')).toBe(
			false,
		);
		expect(isOfAnotherVersion(named('v1'), 'v2')).toBe(true);
	});
	it('is false for a page that quotes such a script before its own', () => {
		expect(isOfAnotherVersion(named('v1') + named('v2'), 'v2')).toBe(false);
	});
});
