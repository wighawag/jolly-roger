import {existsSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import type {Plugin} from 'vite';

/** What the service worker imports: the paths of the files, base-relative. */
const MODULE = 'virtual:emitted-app-files';

/**
 * Tells the service worker every file the build emitted for the app, so that it
 * precaches all of them (`src/service-worker/index.ts`).
 *
 * WHY. `$app/manifest`'s `immutable` is read off Vite's client manifest, which
 * does not list the WEB WORKERS (`new Worker(new URL('./x.ts', import.meta.url))`,
 * emitted under `_app/immutable/workers/`; `@sveltejs/kit` 3.4.1,
 * `collect_immutable` in `src/exports/vite/build`). An app that runs one then
 * opened offline and failed where it started it (a game whose offline world is a
 * chain in a worker).
 *
 * HOW. By reading the client's output directory rather than any list, so a kind
 * of file that Kit's list does not know is not missed either. SvelteKit builds
 * the service worker last, into that same directory, when everything else is
 * there. Source maps are left out: only developer tools ask for them.
 *
 * A build that finds nothing FAILS: it means Kit no longer builds in that order
 * or writes there, and an empty list would be the bug again, with no sign of it.
 * In `vite dev` there is no output, and the list is empty.
 */
export function emittedAppFiles(options: {appDir?: string} = {}): Plugin {
	const appDir = options.appDir ?? '_app';
	const id = `\0${MODULE}`;
	return {
		name: 'emitted-app-files',
		resolveId(source) {
			return source === MODULE ? id : undefined;
		},
		load(loaded) {
			if (loaded !== id) return;
			const {command, root, build} = this.environment.config;
			const files =
				command === 'build'
					? listAppFiles(resolve(root, build.outDir), appDir)
					: [];
			if (command === 'build' && files.length === 0) {
				throw new Error(
					`emitted-app-files: no file under ${appDir}/immutable in ${build.outDir} while the service worker is built (see vite.emitted-app-files.ts)`,
				);
			}
			return `export const emitted = ${JSON.stringify(files)};`;
		},
	};
}

/** The files under `<appDir>/immutable` of `dir`, relative to it, sorted. */
export function listAppFiles(dir: string, appDir: string): string[] {
	const immutable = join(dir, appDir, 'immutable');
	if (!existsSync(immutable)) return [];
	return readdirSync(immutable, {recursive: true, withFileTypes: true})
		.filter((entry) => entry.isFile() && !entry.name.endsWith('.map'))
		.map((entry) =>
			join(entry.parentPath, entry.name)
				.slice(dir.length + 1)
				.replaceAll('\\', '/'),
		)
		.sort();
}
