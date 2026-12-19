import {describe, it, expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

/**
 * THE UNIT TESTS' WORLD IS REACHED ONLY THROUGH `#app-specific/test-world`.
 *
 * `test/lib/app-world.ts` names what an embedded world must deploy for the
 * app's context to work (its deploy scripts, the rocketh setup, the contract
 * the app reads), and every suite that boots a world reads it. A game below
 * replaces the app's contracts, and so this module: it writes its own and
 * points `#app-specific/test-world` (web/package.json, already its own) at
 * it, as `#app-specific/e2e` names its pages, and edits no stem file. That
 * only works if no test imports `app-world` by path: one that did would keep
 * booting the template's contracts, and a game would have to keep them, or
 * own the test, to go on running it.
 */
const webRoot = resolve(new URL('..', import.meta.url).pathname);

const IMPORTS_THE_MODULE =
	/(?:from\s*|import\s*\(\s*|import\s+)['"](?:\.\.?\/)+(?:[\w-]+\/)*app-world(?:\.js|\.ts)?['"]/;

describe("the unit tests' world", () => {
	it('is a subpath import a game points at its own module', () => {
		const pkg = JSON.parse(
			readFileSync(resolve(webRoot, 'package.json'), 'utf8'),
		) as {imports?: Record<string, string>};
		expect(Object.keys(pkg.imports ?? {})).toContain(
			'#app-specific/test-world',
		);
	});

	it('is imported by path by no test', () => {
		const tests = execFileSync('git', ['ls-files', 'test'], {
			cwd: webRoot,
			encoding: 'utf8',
		})
			.split('\n')
			.filter((path) => /\.(ts|js|svelte)$/.test(path));
		const read = (path: string) => readFileSync(resolve(webRoot, path), 'utf8');
		// Guards the guard: the suites that boot a world are found, through the alias.
		expect(
			tests.some((path) =>
				/['"]#app-specific\/test-world['"]/.test(read(path)),
			),
		).toBe(true);
		const offenders = tests.filter((path) =>
			IMPORTS_THE_MODULE.test(read(path)),
		);
		expect(
			offenders,
			'these import app-world by path: read #app-specific/test-world',
		).toEqual([]);
	});
});
