// How the worker looks a request up in its caches (src/service-worker/cached.ts).
import {describe, expect, it, vi} from 'vitest';
import {cachedResponse} from '../../src/service-worker/cached';

describe('cachedResponse', () => {
	/**
	 * THE PRECACHE IS KEYED BY URL, so a lookup must not honour `Vary`. The
	 * precache is filled by `cache.addAll`, whose requests carry no `Origin`,
	 * while a module script's request does; a host that answers `Vary: Origin`
	 * (SvelteKit 3's preview server does) then made every lazily imported chunk
	 * miss the cache, and the app failed offline though every file was cached
	 * (infinite-gambit's offline presets, template-tree-features K5e).
	 */
	it('ignores Vary, so a request carrying Origin finds what addAll cached', async () => {
		const response = new Response('export {}', {
			headers: {'content-type': 'text/javascript', vary: 'Origin'},
		});
		const match = vi.fn(
			async (_request: RequestInfo | URL, options?: CacheQueryOptions) =>
				options?.ignoreVary ? response : undefined,
		);
		const caches = {match} as unknown as CacheStorage;
		const request = new Request('https://app.example/_app/immutable/x.js', {
			headers: {origin: 'https://app.example'},
		});
		expect(await cachedResponse(caches, request)).toBe(response);
		expect(match).toHaveBeenCalledWith(request, {ignoreVary: true});
	});
});
