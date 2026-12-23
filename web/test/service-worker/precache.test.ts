// What the worker precaches of the app's static files (src/service-worker/precache.ts):
// SvelteKit 3 lists every file of `static/` in `$app/manifest`, so the worker
// leaves some out itself, by path prefix relative to the base.
import {readdirSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {
	isPrecached,
	PRECACHE_EXCLUDED_PREFIXES,
	PRECACHE_REQUIRED_PREFIXES,
	splitPrecache,
} from '../../src/service-worker/precache';

/**
 * LISTS OF THIS FILE'S OWN, never the app's: those are seams a descendant
 * changes in `precache.ts` alone, and these tests are still the stem's there.
 */
const lists = {excluded: ['pwa/'], required: []};
const precached = (
	path: string,
	{excluded, required}: {excluded: string[]; required: string[]} = lists,
) => isPrecached(path, excluded, required);

describe('isPrecached', () => {
	it("leaves out pwag's icons, and only them", () => {
		expect(PRECACHE_EXCLUDED_PREFIXES).toContain('pwa/');
		expect(precached('pwa/favicon-512.png')).toBe(false);
		expect(precached('icon.png')).toBe(true);
	});

	it('leaves out the files a host reads itself and answers 404 for', () => {
		expect(precached('_redirects')).toBe(false);
		expect(precached('/_headers')).toBe(false);
		// whatever the lists say, and only at the root, by that name
		expect(isPrecached('_redirects')).toBe(false);
		expect(precached('_redirects', {excluded: [], required: ['_']})).toBe(
			false,
		);
		expect(precached('docs/_redirects')).toBe(true);
		expect(precached('_headers.png')).toBe(true);
	});

	it('matches a prefix of the path, not a directory of that name further down', () => {
		expect(precached('art/pwa/x.png')).toBe(true);
		expect(precached('pwa-like.png')).toBe(true);
	});

	it('reads a path with a leading slash as relative to the base', () => {
		expect(precached('/pwa/favicon-192.png')).toBe(false);
	});

	it('takes what is required out of what is excluded', () => {
		const conquest = {
			excluded: ['pwa/', 'conquest/'],
			required: ['conquest/fonts/'],
		};
		expect(precached('conquest/map.webp', conquest)).toBe(false);
		expect(precached('conquest/fonts/title.woff2', conquest)).toBe(true);
		expect(precached('icon.png', conquest)).toBe(true);
	});
});

describe('splitPrecache', () => {
	const files = [
		'_redirects',
		'icon.png',
		'pwa/favicon-512.png',
		'art/fonts/title.woff2',
		'art/atlas.png',
		'art/big-map.webp',
	];

	it('makes no static file one the app needs, unless an app says so', () => {
		expect(splitPrecache(files, lists)).toEqual({
			required: [],
			optional: [
				'icon.png',
				'art/fonts/title.woff2',
				'art/atlas.png',
				'art/big-map.webp',
			],
		});
	});

	it('takes what an app needs out of a directory it leaves out', () => {
		expect(
			splitPrecache(files, {
				excluded: ['pwa/', 'art/'],
				required: ['art/fonts/', 'art/atlas.png'],
			}),
		).toEqual({
			required: ['art/fonts/title.woff2', 'art/atlas.png'],
			optional: ['icon.png'],
		});
	});

	it('never takes a file the host keeps to itself, which would fail every install', () => {
		expect(
			splitPrecache(['_redirects', '_headers'], {
				excluded: [],
				required: ['_'],
			}),
		).toEqual({required: [], optional: []});
	});
});

describe("this app's own list", () => {
	it('names files of `static/` that are precached, each entry at least one', () => {
		// One that matches nothing, or a host's file, protects nothing. An entry
		// under `pwa/` needs the icons generated (`pnpm i` does it).
		const files = PRECACHE_REQUIRED_PREFIXES.length
			? readdirSync(new URL('../../static', import.meta.url), {
					recursive: true,
				}).map((file) => String(file).replaceAll('\\', '/'))
			: [];
		const {required} = splitPrecache(files);
		expect(
			PRECACHE_REQUIRED_PREFIXES.filter(
				(prefix) => !required.some((file) => file.startsWith(prefix)),
			),
		).toEqual([]);
	});
});
