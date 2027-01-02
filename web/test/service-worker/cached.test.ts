// How the worker looks a request up in its caches (src/service-worker/cached.ts).
import {describe, expect, it, vi} from 'vitest';
import {
	cachedResponse,
	pageWithoutQuery,
} from '../../src/service-worker/cached';

const ORIGIN = 'https://app.example';
const PAGES = ['/', '/about/'];

/** A page being opened: no script can make a request of this mode. */
const opening = (url: string) => ({url, mode: 'navigate'}) as Request;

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
		expect(await cachedResponse(caches, request, ORIGIN, PAGES)).toBe(response);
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
		expect(
			await cachedResponse(caches, request, ORIGIN, PAGES),
		).toBeUndefined();
		expect(match).toHaveBeenCalledWith(request, undefined);
	});

	it('finds a page under its address without the query', async () => {
		const response = new Response('<!doctype html>');
		const {match, caches} = cachesWith(response);
		const request = opening(`${ORIGIN}/?ref=whatsapp`);
		expect(await cachedResponse(caches, request, ORIGIN, PAGES)).toBe(response);
		expect(match).toHaveBeenCalledWith(`${ORIGIN}/`, {ignoreVary: true});
	});
});

describe('pageWithoutQuery', () => {
	it.each([
		['/?ref=whatsapp', '/'],
		['/?', '/'],
		['/about/?a=1&b=2#part', '/about/'],
	])('%s is the page %s', (asked, page) => {
		expect(pageWithoutQuery(opening(ORIGIN + asked), ORIGIN, PAGES)).toBe(
			ORIGIN + page,
		);
	});

	it('knows a page under a base, and one whose path is encoded', () => {
		const pages = ['/ipfs/cid/', '/ipfs/cid/été/'];
		for (const page of ['/ipfs/cid/', '/ipfs/cid/%C3%A9t%C3%A9/']) {
			expect(
				pageWithoutQuery(opening(`${ORIGIN}${page}?a=1`), ORIGIN, pages),
			).toBe(ORIGIN + page);
		}
		expect(
			pageWithoutQuery(opening(`${ORIGIN}/?a=1`), ORIGIN, pages),
		).toBeUndefined();
	});

	/** THE QUERY MAY SAY WHAT IS ASKED FOR, anywhere but at a prerendered page. */
	it.each([
		['an address that is no page', opening(`${ORIGIN}/download?id=1`)],
		['another origin', opening('https://other.example/?a=1')],
		['a page with no query', opening(`${ORIGIN}/about/#what?`)],
		['a fetch, not a page being opened', new Request(`${ORIGIN}/?a=1`)],
	])('leaves alone %s', (_, request) => {
		expect(pageWithoutQuery(request, ORIGIN, PAGES)).toBeUndefined();
	});
});
