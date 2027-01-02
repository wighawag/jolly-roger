// How the worker finds a request in its caches.

/**
 * The address a prerendered page is cached under, when `request` opens it by one
 * with a query (`/?ref=...`); undefined for any other request.
 *
 * A prerendered page is one file whatever its query, which only its scripts
 * read, and the precache holds it without one. Looked up as asked, a page
 * opened by such a link was not found offline, though every file was cached.
 *
 * Only for `pages`, the prerendered ones (paths, base included): at any other
 * address the query may say what is asked for (`/download?id=1`), and one answer
 * must not stand for another. `ignoreSearch` would do that, and would also find
 * a page under any other query.
 */
export function pageWithoutQuery(
	request: Request,
	origin: string,
	pages: readonly string[],
): string | undefined {
	if (request.mode !== 'navigate') return undefined;
	const url = new URL(request.url);
	url.hash = '';
	// not `url.search`, which is empty for `/?`, another address to the cache
	if (url.origin !== origin || !url.href.includes('?')) return undefined;
	return pages.some((page) => new URL(page, origin).pathname === url.pathname)
		? origin + url.pathname
		: undefined;
}

/**
 * The cached response for `request`, if any of `caches` holds it.
 *
 * For a request to the app's own origin (`origin`, the worker's), `Vary` is
 * ignored: the app's files are the same bytes whoever asks, and the precache
 * is filled by `cache.addAll` and `fetch`, whose requests carry no `Origin`, while a module
 * script's request does. On a host that answers `Vary: Origin` (SvelteKit 3's
 * preview server does), honouring it made every lazily imported chunk miss the
 * cache, so the app failed offline with every file cached (infinite-gambit's
 * offline presets, template-tree-features K5e).
 *
 * Another origin's response keeps its `Vary`: the runtime cache also holds
 * third-party GETs (a CDN, images cached on first use), where `Vary` on
 * `Accept`, `Accept-Language` or `Authorization` means the response differs.
 *
 * A prerendered page is found whatever its query: see `pageWithoutQuery`.
 */
export function cachedResponse(
	caches: CacheStorage,
	request: Request,
	origin: string,
	pages: readonly string[],
): Promise<Response | undefined> {
	const page = pageWithoutQuery(request, origin, pages);
	if (page) return caches.match(page, {ignoreVary: true});
	const sameOrigin = new URL(request.url).origin === origin;
	return caches.match(request, sameOrigin ? {ignoreVary: true} : undefined);
}
