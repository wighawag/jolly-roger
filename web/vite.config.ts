import {defineConfig} from 'vitest/config';
import {playwright} from '@vitest/browser-playwright';
import {execSync} from 'node:child_process';
import devtoolsJson from 'vite-plugin-devtools-json';
import {sveltekit} from '@sveltejs/kit/vite';
import {extraPlugins} from './vite.plugins.js';
import {kitConfig} from './kit.config.js';
import {emittedFiles} from './vite.emitted-files.js';
import {relativeImportedAssets} from './vite.relative-imported-assets.js';
import {solidityDebuggerDefine} from './vite.solidity-debugger.js';
import {publicEnvForBrowserTests} from './test/lib/kit/env-public.js';

let FIRST_COMMIT: string | undefined;

try {
	FIRST_COMMIT = execSync('git rev-list --max-parents=0 HEAD', {
		stdio: ['ignore', 'pipe', 'ignore'],
	})
		.toString()
		.trim();
} catch (e) {
	console.error(e);
}

export default defineConfig(({mode}) => ({
	plugins: [
		devtoolsJson(FIRST_COMMIT ? {uuid: FIRST_COMMIT} : undefined),
		// What THIS project adds, in the one slot every repo in this tree has
		// always put it. Edit `vite.plugins.ts`, not this file: see the note
		// there for why a descendant editing this one buys a merge conflict
		// forever.
		...extraPlugins(),
		// SvelteKit's own options are in `kit.config.ts`, for the same reason.
		sveltekit(kitConfig),
		// What the service worker precaches: the files the build put out, web
		// workers and generated static files included, which SvelteKit's lists
		// leave out.
		emittedFiles({appDir: kitConfig.appDir}),
		// After `sveltekit()`, so it runs after SvelteKit's adapter has written
		// the site: see the file for why (an imported asset's URL in a
		// prerendered page is absolute, sveltejs/kit#9569).
		relativeImportedAssets(),
	],
	define: solidityDebuggerDefine(process.env),
	build: {
		minify: true, // shrink chunks so large files don't stall on slow /
		// throttled connections (an unminified single bundle hung under
		// Chrome's request-level throttling)
		sourcemap: true,
	},
	server: {
		host: '127.0.0.1',
		// Allow all hosts in dev mode so tunnels work instantly
		allowedHosts: mode === 'development' ? true : [],
	},
	test: {
		expect: {requireAssertions: true},
		// HALF THE CORES, because a test run does not own the machine.
		//
		// Vitest defaults to one worker per core, and every worker that touches
		// the app barrel holds its own copy of a large module graph. That is fine
		// alone and falls apart the moment a second suite runs beside it: three of
		// these repos at once (16 cores, 30GB) drove the machine into swap and
		// `test/lib/context/fatal.test.ts` blew its 120s hang guard in ALL THREE,
		// with the whole run taking 27 minutes instead of 30 seconds. The failure
		// looks like a flaky test and is not one: it is 48 forks competing for 8GB.
		//
		// It is not a trade against speed, which is why it is a default rather
		// than something CI passes. Measured on this repo, solo: 19.3s -> 17.4s
		// wall, with transform 65s -> 34s and import 95s -> 46s, because the work
		// saved on contention more than pays for the workers given up. The same
		// three-way run that failed above passes in 80s with this set.
		//
		// A PERCENTAGE, not a number: these repos are cloned onto everything from
		// a laptop to a CI runner, and a hardcoded count is either oversubscribed
		// on the small machine or wasteful on the big one.
		maxWorkers: '50%',
		// THE TWO PROJECTS BELOW MUST NOT RUN AT THE SAME TIME, which is why
		// `test:unit` runs them as two commands rather than letting vitest start
		// both. Vitest runs projects concurrently, and these two do not share a
		// machine well: `client` drives a real headless chromium through
		// playwright while `server` fans a large module graph across forks.
		//
		// Together they are worse than the sum of their parts, measured on this
		// repo. Alone: server 17s, client 9s. Sequentially: 25s. Concurrently
		// (what one plain `vitest run` does): 43s. So splitting them is ~40%
		// FASTER even with the machine to yourself.
		//
		// And it is the difference between passing and hanging when the machine is
		// shared. Three of these repos running `vitest run` at once never
		// finished: killed at 15 minutes, every one of them, with
		// `test/lib/context/fatal.test.ts` blaming its own timeout. The same three
		// with the projects split finish in 1m50s. Neither project is at fault on
		// its own: three concurrent `server` runs pass in 80s and three concurrent
		// `client` runs pass in 50s.
		//
		// `test:unit:watch` deliberately keeps the single-process behaviour: watch
		// mode is one developer on one machine, and the ergonomics are worth more
		// there than the contention costs.
		projects: [
			{
				extends: './vite.config.ts',
				// `$app/env/public` from the `.env` files, for a page SvelteKit
				// did not render: see the plugin's file for why
				plugins: [
					publicEnvForBrowserTests(
						mode,
						new URL('.', import.meta.url).pathname,
					),
				],
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{browser: 'chromium', headless: true}],
					},
					include: ['test/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['test/lib/server/**'],
				},
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['test/**/*.{test,spec}.{js,ts}'],
					exclude: ['test/**/*.svelte.{test,spec}.{js,ts}'],
				},
			},
		],
	},
}));
