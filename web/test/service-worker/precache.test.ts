// What the worker precaches of the app's static files (src/service-worker/precache.ts):
// SvelteKit 3 lists every file of `static/` in `$app/manifest`, so the worker
// leaves some out itself, by path prefix relative to the base.
import {describe, expect, it} from 'vitest';
import {
	isPrecached,
	PRECACHE_EXCLUDED_PREFIXES,
} from '../../src/service-worker/precache';

describe('isPrecached', () => {
	it("leaves out pwag's icons, and only them", () => {
		// `toContain`, not `toEqual`: the list is a seam a descendant appends
		// its own prefixes to (conquest-demo adds 'conquest/'), in
		// `precache.ts` alone, and this test is still the stem's there.
		expect(PRECACHE_EXCLUDED_PREFIXES).toContain('pwa/');
		expect(isPrecached('pwa/favicon-512.png')).toBe(false);
		expect(isPrecached('icon.png')).toBe(true);
	});

	it('leaves out the files a host reads itself and answers 404 for', () => {
		expect(isPrecached('_redirects')).toBe(false);
		expect(isPrecached('/_headers')).toBe(false);
		// whatever list a descendant passes, and only at the root, by that name
		expect(isPrecached('_redirects', [])).toBe(false);
		expect(isPrecached('docs/_redirects')).toBe(true);
		expect(isPrecached('_headers.png')).toBe(true);
	});

	it('matches a prefix of the path, not a directory of that name further down', () => {
		expect(isPrecached('art/pwa/x.png')).toBe(true);
		expect(isPrecached('pwa-like.png')).toBe(true);
	});

	it('reads a path with a leading slash as relative to the base', () => {
		expect(isPrecached('/pwa/favicon-192.png')).toBe(false);
	});

	it('takes the list a descendant extends', () => {
		const excluded = [...PRECACHE_EXCLUDED_PREFIXES, 'conquest/'];
		expect(isPrecached('conquest/map.webp', excluded)).toBe(false);
		expect(isPrecached('icon.png', excluded)).toBe(true);
	});
});
