import {existsSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import type {Plugin} from 'vite';

/** What the service worker imports: the paths of the files, base-relative. */
const MODULE = 'virtual:emitted-files';

/**
 * Tells the service worker which files the build put out, so that it precaches
 * what is there (`src/service-worker/index.ts`): `app`, the app's own code and
 * what it imports, and `files`, the static files beside it.
 *
 * WHY, when `$app/manifest` lists both. Neither list is what a host serves
 * (`@sveltejs/kit` 3.4.1, `src/exports/vite/build/index.js`):
 *
 * - `immutable` is read off Vite's client manifest, which does not list the WEB
 *   WORKERS (`new Worker(new URL('./x.ts', import.meta.url))`, emitted under
 *   `_app/immutable/workers/`). A game whose offline world is a chain in a worker
 *   opened offline, and never started. Nor does it have `_app/manifest.js`, the
 *   chunk of a page that imports `$app/manifest`.
 * - `assets` is `static/` as it was when the build STARTED. What a plugin writes
 *   there during the build (a sprite pipeline) is published and not listed: on a
 *   fresh checkout, so in every CI build, and hidden on a machine that has built
 *   the same files before.
 *
 * HOW. By reading the client's output directory. SvelteKit builds the service
 * worker last, into that same directory, when everything else is there. Left out:
 * source maps, which only developer tools ask for, and `<appDir>/version.json`,
 * which says whether there is a newer build and has to come from the network.
 *
 * A build that finds no app file FAILS: Kit no longer builds in that order or
 * writes there, and an empty list would be the bug again with no sign of it. (An
 * app with `bundleStrategy: 'inline'` or no client code at all, `csr = false`
 * everywhere, may have none either, and would need this to say so.) In `vite dev`
 * there is no output, and both lists are empty.
 */
export function emittedFiles(options: {appDir?: string} = {}): Plugin {
	const appDir = options.appDir ?? '_app';
	const id = `\0${MODULE}`;
	return {
		name: 'emitted-files',
		resolveId(source) {
			return source === MODULE ? id : undefined;
		},
		load(loaded) {
			if (loaded !== id) return;
			const {command, root, build} = this.environment.config;
			const {app, files} =
				command === 'build'
					? listEmitted(resolve(root, build.outDir), appDir)
					: {app: [], files: []};
			if (command === 'build' && app.length === 0) {
				throw new Error(
					`emitted-files: no file under ${appDir}/ in ${build.outDir} while the service worker is built (see vite.emitted-files.ts)`,
				);
			}
			return [
				`export const app = ${JSON.stringify(app)};`,
				`export const files = ${JSON.stringify(files)};`,
			].join('\n');
		},
	};
}

/** The files of a client build in `dir`, relative to it, sorted. */
export function listEmitted(
	dir: string,
	appDir: string,
): {app: string[]; files: string[]} {
	const app: string[] = [];
	const files: string[] = [];
	const paths = existsSync(dir)
		? readdirSync(dir, {recursive: true, withFileTypes: true})
				.filter((entry) => entry.isFile())
				.map((entry) =>
					join(entry.parentPath, entry.name)
						.slice(dir.length + 1)
						.replaceAll('\\', '/'),
				)
				.sort()
		: [];
	for (const path of paths) {
		if (path.startsWith(`${appDir}/`)) {
			// a map of the build's, not a file an app calls `level.map`
			const isSourceMap = /\.(js|css)\.map$/.test(path);
			if (path !== `${appDir}/version.json` && !isSourceMap) {
				app.push(path);
			}
		} else if (
			// Vite's own manifests, and this worker, from the build before in watch
			!path.startsWith('.vite/') &&
			!/^service-worker\.js(\.map)?$/.test(path)
		) {
			files.push(path);
		}
	}
	return {app, files};
}
