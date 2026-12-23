// How the worker looks a request up in its caches (src/service-worker/cached.ts).
import {describe, expect, it, vi} from 'vitest';
import {cachedResponse} from '../../src/service-worker/cached';

const ORIGIN = 'https://app.example';

function cachesWith(response: Response) {
	const match = vi.fn(
		async (_request: RequestInfo | URL, options?: CacheQueryOptions) =>
			options?.ignoreVary ? response : undefined,
	);
	return {match, caches: {match} as unknown as CacheStorage};
}

describe('cachedResponse', () => {
	/**
	 * THE APP'S OWN FILES ARE KEYED BY URL, so their lookup must not honour
	 * `Vary`. The precache is filled by `cache.addAll` and `fetch`, whose requests carry no
	 * `Origin`, while a module script's request does; a host that answers
	 * `Vary: Origin` (SvelteKit 3's preview server does) then made every lazily
	 * imported chunk miss the cache, and the app failed offline though every
	 * file was cached (infinite-gambit's offline presets, template-tree-features
	 * K5e).
	 */
	it('ignores Vary for a request to the app’s own origin', async () => {
		const response = new Response('export {}', {
			headers: {'content-type': 'text/javascript', vary: 'Origin'},
		});
		const {match, caches} = cachesWith(response);
		const request = new Request(`${ORIGIN}/_app/immutable/x.js`, {
			headers: {origin: ORIGIN},
		});
		expect(await cachedResponse(caches, request, ORIGIN)).toBe(response);
		expect(match).toHaveBeenCalledWith(request, {ignoreVary: true});
	});

	/**
	 * ANOTHER ORIGIN'S RESPONSE KEEPS ITS VARY: the runtime cache also holds
	 * third-party GETs (a CDN, images cached on first use), where `Vary` on
	 * `Accept`, `Accept-Language` or `Authorization` means the response is not
	 * the same whoever asks.
	 */
	it('honours Vary for a request to another origin', async () => {
		const {match, caches} = cachesWith(new Response('x'));
		const request = new Request('https://cdn.example/lib.js');
		expect(await cachedResponse(caches, request, ORIGIN)).toBeUndefined();
		expect(match).toHaveBeenCalledWith(request, undefined);
	});
});
