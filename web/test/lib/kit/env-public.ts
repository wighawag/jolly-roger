import {loadEnv, type Plugin} from 'vite';

/**
 * `$app/env/public` for the vitest `client` project (a real browser page),
 * which SvelteKit's own module cannot serve.
 *
 * WHY. In dev, SvelteKit's `$app/env/public` reads the public environment from
 * a global its page sets (`const {env} = globalThis.__sveltekit_dev`). A vitest
 * browser page is not SvelteKit's page, so every module that reaches the
 * environment (through `#lib/kit/env.js`) threw at import ("Cannot destructure
 * property 'env' of 'globalThis.__sveltekit_dev'"), and with it every browser
 * test importing one. Setting that global from a setup file would name
 * SvelteKit's internals, so instead the client project resolves the module
 * itself, to this plugin's: one `export const` per `PUBLIC_*` variable, valued
 * from the same `.env` files a dev build reads (`loadEnv(mode, root,
 * 'PUBLIC_')`). A level that adds a variable adds it to its `.env` (as it must
 * for SvelteKit anyway) and to a `*.env.ts` fragment, and nothing here changes.
 *
 * THE VITEST `client` PROJECT ONLY, never the Playwright e2e: that runs a real
 * build with `PUBLIC_IMPERSONATE_ADDRESSES` empty by construction (QA F18,
 * `scripts/run-e2e-tests.sh`, `playwright.config.ts`), and nothing here may feed
 * it a value. The `server` project needs none of this: SvelteKit's server-side
 * module reads no page global.
 */
export function publicEnvForBrowserTests(mode: string, root: string): Plugin {
	const virtual = 'virtual:test-public-env';
	const id = '\0' + virtual;
	return {
		name: 'test-public-env',
		enforce: 'pre',
		// An alias, not just a resolveId: SvelteKit's plugin resolves
		// `$app/env/public` itself and would win, and aliases run first.
		config: () => ({
			resolve: {alias: [{find: /^\$app\/env\/public$/, replacement: virtual}]},
		}),
		resolveId(source) {
			return source === virtual ? id : undefined;
		},
		load(loaded) {
			if (loaded !== id) return undefined;
			const env = loadEnv(mode, root, 'PUBLIC_');
			return Object.entries(env)
				.map(
					([name, value]) => `export const ${name} = ${JSON.stringify(value)};`,
				)
				.join('\n');
		},
	};
}
