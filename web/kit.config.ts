import adapter from '@sveltejs/adapter-static';
import {execSync} from 'node:child_process';
import {vitePreprocess} from '@sveltejs/vite-plugin-svelte';
import type {sveltekit} from '@sveltejs/kit/vite';

/**
 * SvelteKit's options, handed to its Vite plugin by `vite.config.ts`
 * (`sveltekit(kitConfig)`). This was `svelte.config.js` until SvelteKit 3, which
 * takes its configuration through the plugin.
 *
 * WHY A FILE OF ITS OWN, rather than the options inline in `vite.config.ts`
 * (where `sv migrate` puts them): a descendant that changes SvelteKit's options
 * (a preprocessor, a prerender rule) edits THIS file, as it edited
 * `svelte.config.js`, and leaves `vite.config.ts` alone. The same reason
 * `vite.plugins.ts` exists: see the note there.
 *
 * The aliases are not here: `#lib` (and a descendant's own, such as `#ui/*`)
 * are subpath imports in `package.json`, as SvelteKit 3 asks.
 */
export const kitConfig: NonNullable<Parameters<typeof sveltekit>[0]> = {
	// Consult https://svelte.dev/docs/kit/integrations
	// for more information about preprocessors
	preprocess: vitePreprocess(),

	// THE TESTS GENERATE THEIR FILES APART from the dev server's. Vitest runs this
	// plugin as the dev server does, and SvelteKit writes the public environment
	// into `outDir`: a test run, whose mode is `test`, emptied there what the
	// dev server had from its own mode's file, and the page being worked on lost its
	// settings with no word of it. `test/dev-server-files.test.ts` holds it.
	outDir: process.env.VITEST ? '.svelte-kit/vitest' : '.svelte-kit',

	version: {
		name: version(),
		// Never poll for a new deployment: nothing reads `updated`, the update
		// notice is the service worker's. SvelteKit 3 still checks once when the
		// window regains focus or becomes visible, which this does not turn off:
		// one `_app/version.json` fetch, relative to the base.
		pollInterval: 0,
	},
	adapter: adapter({
		assets: 'build',
		pages: 'build',
		fallback: '404.html', // SPA fallback - serves as 404 page on IPFS/static hosts
	}),
	serviceWorker: {
		// we handle it ourselves: the worker is src/service-worker/index.ts and
		// registration is driven by src/lib/core/service-worker/index.ts
		register: false,
	},
	paths: {
		// this is to make it work on ipfs (on an unknown path)
		relative: true,
	},
	output: {
		bundleStrategy: 'split', // code-split per route so the initial
		// bundle is small; a single large file stalls under slow /
		// throttled connections (and 'single' is not required for IPFS
		// since paths.relative is already true).
	},
};

/**
 * The build's version: `SVELTEKIT_VERSION_NAME` when the build is given one (a
 * build with no git, such as ethereum-lan-node's LAN package, which sets it to
 * its source's revision), else the git commit, `-dirty` with uncommitted
 * changes, else a timestamp.
 */
function version(): string {
	const given = process.env.SVELTEKIT_VERSION_NAME;
	if (given) return given;
	let VERSION = `timestamp_${Date.now()}`;
	try {
		VERSION = execSync('git rev-parse --short HEAD', {
			stdio: ['ignore', 'pipe', 'ignore'],
		})
			.toString()
			.trim();
		try {
			// This command returns empty string if no changes
			const output = execSync('git status --porcelain', {encoding: 'utf8'});
			if (output.trim().length > 0) {
				VERSION += '-dirty';
				console.warn(`[!] repo has some uncommited changes...`);
			}
		} catch (error) {
			console.error('Error checking git status:', error);
			process.exit(1);
		}
	} catch (e) {
		console.error(e);
	}
	return VERSION;
}
