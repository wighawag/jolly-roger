// How the worker fills its cache on install, and which failure fails it.
//
// It takes `fetch` and the cache as parameters so it can be tested without a
// service worker runtime (see test/service-worker/).

type Precache = {
	addAll(urls: string[]): Promise<void>;
	put(url: string, response: Response): Promise<void>;
};

export type FillPrecacheParams = {
	caches: {
		has(name: string): Promise<boolean>;
		open(name: string): Promise<Precache>;
		delete(name: string): Promise<boolean>;
	};
	/** The cache to fill, named by the version. */
	name: string;
	fetch: (url: string) => Promise<Response>;
	/**
	 * What the app does not work without: its code, its pages, and the static
	 * files it says it needs (`PRECACHE_REQUIRED_PREFIXES`).
	 */
	required: string[];
	/** The other files of `static/` it precaches (`./precache.ts`). */
	files: string[];
	/** Told of each static file the host will not serve. */
	leftOut: (url: string, status: number) => void;
};

/**
 * The host's own answer: it does not serve this file, and asking again rarely
 * changes that. Any other failure (a 5xx, a 429) is likely to pass.
 */
const NOT_SERVED: readonly number[] = [403, 404, 410];

/**
 * Fill the cache, or reject, which fails the install.
 *
 * THE APP ITSELF IS ALL OR NOTHING, the static files it says it needs included.
 * A worker with some of them answers offline with an app that breaks partway, and
 * replaces a worker that had them all. When an update's install fails, the
 * version before it goes on serving and a later update check tries again; when
 * the first one does, the page works as it does with no worker, and its next load
 * registers again.
 *
 * ANY OTHER STATIC FILE THE HOST WILL NOT SERVE IS LEFT OUT. The app works
 * without it, and to fail would be to fail at every visit: a site with no worker
 * at all, no offline use and no notifications, for one file (Cloudflare Pages and
 * its `_redirects`). If it is served after all, the worker's cache-first rule
 * stores it on first use, as any file left out of the precache.
 *
 * One of those that failed for a reason likely to pass still fails the install:
 * left out, it would be missing offline until a page had used it online.
 *
 * A FAILED INSTALL LEAVES NO CACHE BEHIND, unless it was there before: two
 * builds may share a version's name, and that cache may be the active or the
 * waiting worker's. One left by an install the browser cut short is kept too,
 * since the two cannot be told apart here.
 */
export async function fillPrecache(params: FillPrecacheParams): Promise<void> {
	const {caches, name, fetch, required, files, leftOut} = params;
	const existed = await caches.has(name);
	const cache = await caches.open(name);
	try {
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
	} catch (error) {
		// the failure to report is the one above, whatever becomes of this
		if (!existed) await caches.delete(name).catch(() => {});
		throw error;
	}
}
