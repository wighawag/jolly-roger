// Which of the app's static files the worker precaches on install, and which of
// those the app cannot do without.
//
// SvelteKit 2 let `svelte.config.js` filter the worker's file list
// (`serviceWorker.files`); SvelteKit 3 removed that option, and `$app/manifest`
// lists every file of `static/`. So the worker filters them itself, here.
//
// TWO SEAMS FOR DESCENDANTS, a line each. A project with static files it does not
// want downloaded on every install and every new version (large art, media) adds
// their directory to `PRECACHE_EXCLUDED_PREFIXES`: a file left out is still
// cached on first use by the worker's cache-first rule. One that is broken
// offline without some static files adds those to `PRECACHE_REQUIRED_PREFIXES`.

/**
 * Path prefixes, relative to the base (`$app/manifest`'s `assets` paths), of
 * the static files left out of the precache.
 *
 * `pwa/` holds the icons and splash screens pwag generates: the browser fetches
 * the few it needs itself, and the rest are never requested.
 */
export const PRECACHE_EXCLUDED_PREFIXES: readonly string[] = ['pwa/'];

/**
 * Path prefixes, relative to the base, of the static files the app does not work
 * without: a game's fonts, its atlas. A whole path is a prefix too, and also
 * takes any longer path that starts with it. They are precached even
 * under an excluded prefix, and count as the app's own code: if one fails,
 * whatever the reason, the install fails (`./fill-precache.ts`). So name only
 * files every host of the app serves. None here: this app works without its
 * static files.
 */
export const PRECACHE_REQUIRED_PREFIXES: readonly string[] = [];

/**
 * Files a host reads itself: redirect and header rules (Netlify, Cloudflare
 * Pages, IPFS gateways). No page asks for them, and Cloudflare Pages answers
 * 404 for their URLs. Apart from the lists above so that a descendant's own can
 * neither lose them nor ask for them.
 */
const HOST_FILES: readonly string[] = ['_redirects', '_headers'];

const startsWithOneOf = (path: string, prefixes: readonly string[]) =>
	prefixes.some((prefix) => path.startsWith(prefix));

/** Whether the static file at `path` (relative to the base) is precached. */
export function isPrecached(
	path: string,
	excluded: readonly string[] = PRECACHE_EXCLUDED_PREFIXES,
	required: readonly string[] = PRECACHE_REQUIRED_PREFIXES,
): boolean {
	const relative = path.replace(/^\/+/, '');
	return (
		!HOST_FILES.includes(relative) &&
		(startsWithOneOf(relative, required) ||
			!startsWithOneOf(relative, excluded))
	);
}

/** The static files to precache, those the app needs apart from the others. */
export function splitPrecache<Path extends string>(
	paths: readonly Path[],
	lists: {
		excluded?: readonly string[];
		required?: readonly string[];
	} = {},
): {required: Path[]; optional: Path[]} {
	const {required = PRECACHE_REQUIRED_PREFIXES} = lists;
	const precached = paths.filter((path) =>
		isPrecached(path, lists.excluded, required),
	);
	const needed = (path: Path) =>
		startsWithOneOf(path.replace(/^\/+/, ''), required);
	return {
		required: precached.filter(needed),
		optional: precached.filter((path) => !needed(path)),
	};
}
