// How the worker finds a request in its caches.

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
 */
export function cachedResponse(
	caches: CacheStorage,
	request: Request,
	origin: string,
): Promise<Response | undefined> {
	const sameOrigin = new URL(request.url).origin === origin;
	return caches.match(request, sameOrigin ? {ignoreVary: true} : undefined);
}
