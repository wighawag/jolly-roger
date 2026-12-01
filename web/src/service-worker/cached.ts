// How the worker finds a request in its caches.

/**
 * The cached response for `request`, if any of `caches` holds its URL.
 *
 * `ignoreVary`, because the precache is keyed by URL on purpose. It is filled
 * by `cache.addAll`, whose requests carry no `Origin`, while a module script's
 * request does: on a host that answers `Vary: Origin` (SvelteKit 3's preview
 * server does), honouring `Vary` made every lazily imported chunk miss the
 * cache, so the app failed offline with every file cached (infinite-gambit's
 * offline presets, template-tree-features K5e). What the worker caches here is
 * the same bytes whoever asks.
 */
export function cachedResponse(
	caches: CacheStorage,
	request: Request,
): Promise<Response | undefined> {
	return caches.match(request, {ignoreVary: true});
}
