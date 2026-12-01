import {readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {Plugin} from 'vite';

/**
 * Makes the IMPORTED assets of the prerendered pages relative, as
 * `paths.relative` already makes SvelteKit's own links, so a static build
 * keeps working under a base it cannot know (a path gateway's
 * `/ipfs/<cid>/`).
 *
 * WHY. An asset a component imports (`import src from './a.png'`, a `?url`
 * import, the `srcset` of `@sveltejs/enhanced-img`) is written by SvelteKit's
 * server build as `/_app/immutable/assets/...`, absolute whatever
 * `paths.relative` says: its `renderBuiltUrl` returns `base + filename` for
 * the SSR build ("SSR builds should use an absolute path in JS modules",
 * `@sveltejs/kit` 3.4.1 `src/exports/vite/build/index.js`, and Kit 2 alike).
 * The prerendered HTML then names a URL outside the CID, and hydration does not
 * fix an attribute. Reported upstream as sveltejs/kit#9569 ("the issue only
 * remains for imported asset URLs"). Remove this plugin once SvelteKit makes
 * them relative itself. Nothing in the root turns red when it does (the root
 * imports no asset): to find out, run the reproduction's `check.mjs`
 * (github.com/wighawag/sveltekit-relative-imported-assets) on the new Kit, or
 * drop the plugin and rerun conquest-website-2's path-gateway e2e case.
 *
 * HOW. After SvelteKit's adapter has written the site (a `buildApp` hook with
 * `order: 'post'`, registered after `sveltekit()`, so it runs after Kit's own,
 * which is also `post`), every `.html` file under `dir` is read, and the page's
 * own prefix is taken from SvelteKit's link to its client entry
 * (`./_app/immutable/entry/start...`, `../_app/...`). A page whose entry link is
 * absolute (the SPA fallback, which SvelteKit always writes absolute, or a
 * build without `paths.relative`) is left alone. In the others, an attribute
 * value (`src`, `srcset`, `href`, `poster`) starting with `/_app/immutable/`,
 * a `srcset` candidate that does, or a CSS `url(...)` in a `style` attribute
 * that does (an imported image used as a background), gets the page's prefix
 * instead of `/`.
 *
 * WHAT IT DOES NOT COVER, each a page left as SvelteKit wrote it: a page with
 * no `_app/immutable/entry/` link to read its prefix from (`csr = false`, the
 * `inline` and perhaps `single` bundle strategies, a `handle` that filters the
 * preloads); a non-empty `paths.base` (the absolute URLs then start with the
 * base, not with `/_app/`); a `style` whose `url(...)` is quoted as `&quot;`;
 * any other attribute or a `<style>` element. The build WARNS, naming the
 * page, when a page SvelteKit wrote relative (an entry link with a relative
 * prefix, or its relative `base: new URL("..", location)`) still names
 * `/_app/immutable/` absolute after the rewrite, which catches the `inline` and
 * `single` strategies, a filtering `handle`, a `&quot;` style url, other
 * attributes and `<style>` elements. It does NOT catch a `csr = false` page
 * (SvelteKit then writes neither the entry link nor its inline base) or a
 * non-empty `paths.base` (the URLs start `/<base>/_app/immutable/`): those
 * pass silently.
 *
 * Self-contained (node and vite only), so it can become a package of its own.
 */
export function relativeImportedAssets(options: {dir?: string} = {}): Plugin {
	const dir = options.dir ?? 'build';
	return {
		name: 'relative-imported-assets',
		apply: 'build',
		buildApp: {
			order: 'post',
			async handler() {
				for (const file of htmlFiles(dir)) {
					const html = readFileSync(file, 'utf8');
					const rewritten = relativiseImportedAssets(html);
					if (rewritten !== html) writeFileSync(file, rewritten);
					const left = absoluteLeft(rewritten);
					if (left > 0) {
						console.warn(
							`relative-imported-assets: ${file} still names ${left} absolute /_app/immutable/ URL(s) in a page SvelteKit wrote relative; it will leave a path gateway's base (see vite.relative-imported-assets.ts)`,
						);
					}
				}
			},
		},
	};
}

const APP_IMMUTABLE = '/_app/immutable/';

/**
 * The page's relative prefix (`./`, `../`, ...) as SvelteKit wrote it in the
 * link to its client entry, or `undefined` when that link is absolute or absent.
 */
export function pagePrefix(html: string): string | undefined {
	const entry = /\shref="((?:\.\.?\/)+)_app\/immutable\/entry\//.exec(html);
	return entry?.[1];
}

/**
 * How many absolute `/_app/immutable/` URLs are left in an attribute value of
 * a page SvelteKit wrote relative (0 for a page it wrote absolute, such as the
 * SPA fallback, where they are all expected).
 */
export function absoluteLeft(html: string): number {
	const relative =
		pagePrefix(html) !== undefined ||
		/base: new URL\("\.\.?(?:\/\.\.)*", location\)/.test(html);
	if (!relative) return 0;
	return (html.match(/(?:="|,\s*|url\(['"]?|&quot;)\/_app\/immutable\//g) ?? [])
		.length;
}

const ATTRIBUTE = /(\s(?:src|srcset|href|poster)=")([^"]*)"/g;
const STYLE = /(\sstyle=")([^"]*)"/g;
const CSS_URL = /url\((['"]?)\/_app\/immutable\//g;

/** `html` with its absolute imported-asset URLs made relative to the page. */
export function relativiseImportedAssets(html: string): string {
	const prefix = pagePrefix(html);
	if (!prefix) return html;
	return html
		.replace(STYLE, (_, start: string, value: string) => {
			const relative = value.replace(
				CSS_URL,
				(_url, quote: string) => `url(${quote}${prefix}_app/immutable/`,
			);
			return `${start}${relative}"`;
		})
		.replace(ATTRIBUTE, (whole, start: string, value: string) => {
			if (!value.includes(APP_IMMUTABLE)) return whole;
			// a srcset is candidates separated by commas; any other value is one URL
			const relative = value
				.split(',')
				.map((candidate) => {
					const lead = /^\s*/.exec(candidate)![0];
					const rest = candidate.slice(lead.length);
					return rest.startsWith(APP_IMMUTABLE)
						? lead + prefix + rest.slice(1)
						: candidate;
				})
				.join(',');
			return `${start}${relative}"`;
		});
}

function htmlFiles(root: string): string[] {
	const out: string[] = [];
	const walk = (path: string) => {
		for (const name of readdirSync(path)) {
			const child = join(path, name);
			if (statSync(child).isDirectory()) walk(child);
			else if (name.endsWith('.html')) out.push(child);
		}
	};
	walk(root);
	return out;
}
