import {describe, it, expect} from 'vitest';
import {readFileSync, statSync} from 'node:fs';
import {kitConfig} from '../kit.config';

/**
 * A TEST RUN LEAVES A RUNNING DEV SERVER ALONE. SvelteKit writes the public
 * environment into its `outDir`, for the tests as for the dev server, and each
 * with the values it was started with: in one folder, `pnpm test` emptied the
 * settings of the page being worked on. See `outDir` in `kit.config.ts`.
 */
const web = new URL('..', import.meta.url).pathname;

describe('the files SvelteKit generates for the tests', () => {
	it('are in a folder of their own', () => {
		expect(kitConfig.outDir).toBe('.svelte-kit/vitest');
		// and it is really used: a test run wrote it (this one, in a fresh clone)
		const env = `${web}${kitConfig.outDir}/generated/dev/env/public/client.js`;
		expect(statSync(env).isFile()).toBe(true);
	});

	it('are not where the types are read from', () => {
		const tsconfig = readFileSync(`${web}tsconfig.json`, 'utf8');
		expect(tsconfig).toContain('"rootDirs": [".", "./.svelte-kit/types"]');
	});
});
