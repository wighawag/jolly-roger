// How the worker fills its cache on install, and which failure fails it.
//
// It takes `fetch` and the cache as parameters so it can be tested without a
// service worker runtime (see test/service-worker/).

export type FillPrecacheParams = {
	cache: {
		addAll(urls: string[]): Promise<void>;
		put(url: string, response: Response): Promise<void>;
	};
	fetch: (url: string) => Promise<Response>;
	/** What the app is made of: its code and its pages. */
	required: string[];
	/** The files of `static/` it precaches (`./precache.ts`). */
	files: string[];
	/** Told of each static file the host will not serve. */
	leftOut: (url: string, status: number) => void;
};

/**
 * The host's own answer, the same however often it is asked: it does not serve
 * this file. Any other failure (a 5xx, a 429) may pass.
 */
const NOT_SERVED: readonly number[] = [403, 404, 410];

/**
 * Fill the cache, or reject, which fails the install.
 *
 * THE APP ITSELF IS ALL OR NOTHING. A worker with some of its chunks or pages
 * answers offline with an app that breaks partway, and replaces a worker that
 * had them all. A failed install changes nothing: the version before it goes on
 * serving, and the browser tries again.
 *
 * A STATIC FILE THE HOST WILL NOT SERVE IS LEFT OUT. The app is whole without
 * it, and to fail would be to fail for ever, since asking again gets the same
 * answer: a site with no worker at all, no offline use and no notifications,
 * for one file (Cloudflare Pages and its `_redirects`). It is asked of the
 * network when a page wants it, as any file left out of the precache is.
 *
 * A static file that failed for a reason that may pass still fails the install:
 * leaving it out would keep it missing offline until the next version, for an
 * error that was gone a minute later.
 */
export async function fillPrecache(params: FillPrecacheParams): Promise<void> {
	const {cache, fetch, required, files, leftOut} = params;
	await Promise.all([
		cache.addAll(required),
		...files.map(async (url) => {
			const response = await fetch(url);
			if (response.ok) {
				await cache.put(url, response);
			} else if (NOT_SERVED.includes(response.status)) {
				leftOut(url, response.status);
			} else {
				throw new Error(`${url}: HTTP ${response.status}`);
			}
		}),
	]);
}
