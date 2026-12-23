// How the worker fills its cache on install (src/service-worker/fill-precache.ts):
// what the app cannot run without is all there or the install fails; a static
// file the host will not serve is left out.
import {describe, expect, it, vi} from 'vitest';
import {fillPrecache} from '../../src/service-worker/fill-precache';

function harness(answers: Record<string, number | Error>) {
	const stored: string[] = [];
	const fetch = vi.fn(async (url: string) => {
		const answer = answers[url] ?? 200;
		if (answer instanceof Error) throw answer;
		return new Response(url, {status: answer});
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
	const leftOut = vi.fn();
	const fill = () =>
		fillPrecache({
			cache,
			fetch,
			required: ['/', '/app.js'],
			files: ['/icon.png', '/art.webp'],
			leftOut,
		});
	return {fill, stored, leftOut};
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
		'fails on a static file answered %i: that passes, and the browser tries again',
		async (status) => {
			const {fill} = harness({'/icon.png': status});
			await expect(fill()).rejects.toThrow(`/icon.png: HTTP ${status}`);
		},
	);

	it('fails on a static file the network lost', async () => {
		const {fill} = harness({'/icon.png': new TypeError('Failed to fetch')});
		await expect(fill()).rejects.toThrow('Failed to fetch');
	});

	it('fails on any file the app is made of, missing or not', async () => {
		for (const status of [404, 500]) {
			const {fill} = harness({'/app.js': status});
			await expect(fill()).rejects.toThrow('Request failed');
		}
	});
});
