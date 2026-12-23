// Which of the app's static files the worker precaches on install.
//
// SvelteKit 2 let `svelte.config.js` filter the worker's file list
// (`serviceWorker.files`); SvelteKit 3 removed that option, and `$app/manifest`
// lists every file of `static/`. So the worker filters them itself, here.
//
// A SEAM FOR DESCENDANTS: a project with static files it does not want
// downloaded on every install and every new version (large art, media) adds
// their directory below, and that is the one line it changes. A file left out
// is still cached on first use by the worker's cache-first rule.

/**
 * Path prefixes, relative to the base (`$app/manifest`'s `assets` paths), of
 * the static files left out of the precache.
 *
 * `pwa/` holds the icons and splash screens pwag generates: the browser fetches
 * the few it needs itself, and the rest are never requested.
 */
export const PRECACHE_EXCLUDED_PREFIXES: readonly string[] = ['pwa/'];

/**
 * Files a host reads itself: redirect and header rules (Netlify, Cloudflare
 * Pages, IPFS gateways). No page asks for them, and Cloudflare Pages answers
 * 404 for their URLs. Apart from the list above so that a descendant's own list
 * cannot lose them.
 */
const HOST_FILES: readonly string[] = ['_redirects', '_headers'];

/** Whether the static file at `path` (relative to the base) is precached. */
export function isPrecached(
	path: string,
	excluded: readonly string[] = PRECACHE_EXCLUDED_PREFIXES,
): boolean {
	const relative = path.replace(/^\/+/, '');
	return (
		!HOST_FILES.includes(relative) &&
		!excluded.some((prefix) => relative.startsWith(prefix))
	);
}
