import {describe, it, expect} from 'vitest';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';

/**
 * Every subpath import in `package.json`'s `imports` names a path that exists.
 *
 * Some of them are where a descendant plugs in: `#ui/*` (which kit paints
 * `core/`), `#app-specific` (which app the framework is composed with) and
 * `#app-specific/e2e` (where the e2e suites read the app's pages from); a
 * template below may add its own beside them. A descendant points each at its
 * own module, and a merge from upstream can
 * point it back at a path the descendant deleted long ago, in a hunk that
 * merges CLEANLY. That happened in the first trial cascade of the app slot
 * into reveal-or-die: the alias (then in `svelte.config.js`) arrived aimed at
 * the template's `src/lib/placement/game.ts`, a directory that game had
 * deleted, with no conflict reported.
 *
 * Nothing else catches it at the moment it is made. An import's target is not
 * an import, so `offshoot tree check imports` never reads it;
 * `svelte-check` does fail, but only in whichever files import it, with a
 * "cannot find module" that points away from the line that caused it. This
 * test names the line.
 *
 * It lives HERE, where `#app-specific` is introduced, so every descendant
 * inherits it with the import. It reads `package.json` itself, as Node, Vite
 * and TypeScript all do.
 */
const webRoot = resolve(new URL('..', import.meta.url).pathname);

function imports(): Record<string, string> {
	const pkg = JSON.parse(
		readFileSync(resolve(webRoot, 'package.json'), 'utf8'),
	) as {imports?: Record<string, string>};
	return pkg.imports ?? {};
}

/**
 * What must exist for a target: the directory of a `dir/*` target, else the
 * file, whose `.js` names a `.ts` source as the tree writes it
 * (`./src/lib/index.js` for `index.ts`).
 */
function targetExists(target: string): boolean {
	if (target.endsWith('/*'))
		return existsSync(resolve(webRoot, target.slice(0, -2)));
	const path = resolve(webRoot, target);
	return existsSync(path) || existsSync(path.replace(/\.js$/, '.ts'));
}

describe("package.json's subpath imports", () => {
	it('declares the imports a descendant plugs into', () => {
		// Guards the guard: an empty or unreadable map would make the test below
		// pass without checking anything.
		const names = Object.keys(imports());
		expect(names).toContain('#lib');
		expect(names).toContain('#lib/*');
		expect(names).toContain('#ui/*');
		expect(names).toContain('#app-specific');
		expect(names).toContain('#app-specific/e2e');
	});

	it('points every import at a path that exists', () => {
		const missing = Object.entries(imports())
			.filter(([, target]) => !targetExists(target))
			.map(([name, target]) => `${name} -> ${target}`);
		expect(missing).toEqual([]);
	});
});
