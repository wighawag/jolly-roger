// @subpath-imports-ignore-file: the fixtures below are the old specifiers on purpose
import {spawnSync} from 'node:child_process';
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, describe, expect, it} from 'vitest';
import {rewrite, withExtension} from '../../scripts/subpath-imports.mjs';

/**
 * `scripts/subpath-imports.mjs` rewrites `$lib`, `$ui/` and `$app-specific`
 * into subpath imports, and every node of the tree runs it on its own tree
 * before merging its stem's. A wrong rewrite there is a wrong import at every
 * node at once, and a rewrite that differs between two runs is a conflict in
 * every merge, so the rule and its idempotence are pinned here.
 */
const SCRIPT = fileURLToPath(
	new URL('../../scripts/subpath-imports.mjs', import.meta.url),
);

/** A target directory holding these files, as `exists` sees it. */
function files(...paths: string[]) {
	const set = new Set(paths);
	return (alias: string, subpath: string) => set.has(`${alias}/${subpath}`);
}

describe('withExtension', () => {
	const has =
		(...paths: string[]) =>
		(p: string) =>
			paths.includes(p);

	it('gives a subpath the extension of the file that exists, in sv order', () => {
		expect(withExtension('a/b', has('a/b.ts', 'a/b.js'))).toBe('a/b.js');
		expect(withExtension('a/b', has('a/b.js'))).toBe('a/b.js');
		expect(withExtension('a/b', has('a/b/index.ts'))).toBe('a/b/index.js');
		expect(withExtension('a/b', has('a/b/index.js'))).toBe('a/b/index.js');
	});

	it('keeps an extension that names the file', () => {
		expect(withExtension('A.svelte', has('A.svelte'))).toBe('A.svelte');
		expect(withExtension('a/b.ts', has('a/b.ts'))).toBe('a/b.js');
	});

	it('keeps a `.js` whose source is `.ts`: the form SvelteKit documents', () => {
		expect(withExtension('hooks.js', has('hooks.ts'))).toBe('hooks.js');
		expect(withExtension('card/index.js', has('card/index.ts'))).toBe(
			'card/index.js',
		);
	});

	it('finds nothing when no file matches', () => {
		expect(withExtension('nope', has())).toBeUndefined();
		expect(withExtension('nope.js', has())).toBeUndefined();
	});
});

describe('rewrite', () => {
	const exists = files(
		'$lib/index.ts',
		'$lib/kit/paths.ts',
		'$lib/core/utils/web/hooks.ts',
		'$lib/Head.svelte',
		'$ui/button/index.ts',
		'$ui/card/index.ts',
	);

	it('rewrites imports, dynamic imports and prose in backticks', () => {
		const before = [
			`import {route} from '$lib';`,
			`import {url} from "$lib/kit/paths";`,
			`import {onDocumentLoaded} from '$lib/core/utils/web/hooks.js';`,
			`import Head from '$lib/Head.svelte';`,
			`const m = await import('$lib/kit/paths');`,
			`// see \`$lib/kit/paths\``,
			`import {Button} from '$ui/button';`,
			`import * as Card from '$ui/card/index.js';`,
			`import {MAIN_PAGE} from '$app-specific';`,
		].join('\n');
		expect(rewrite(before, exists)).toEqual({
			content: [
				`import {route} from '#lib';`,
				`import {url} from "#lib/kit/paths.js";`,
				`import {onDocumentLoaded} from '#lib/core/utils/web/hooks.js';`,
				`import Head from '#lib/Head.svelte';`,
				`const m = await import('#lib/kit/paths.js');`,
				`// see \`#lib/kit/paths.js\``,
				`import {Button} from '#ui/button/index.js';`,
				`import * as Card from '#ui/card/index.js';`,
				`import {MAIN_PAGE} from '#app-specific';`,
			].join('\n'),
			unresolved: [],
		});
	});

	it('normalises a #-specifier an earlier run wrote with .ts, and leaves one naming no file', () => {
		const before = [
			`import {url} from '#lib/kit/paths.ts';`,
			`import {Button} from '#ui/button/index.ts';`,
			`import * as Card from '#ui/card/index.js';`,
			`import {x} from '#lib/deployments';`,
			`// see #lib/kit/paths.ts and #lib/Head.svelte`,
			`import {MAIN_PAGE} from '#app-specific';`,
		].join('\n');
		expect(rewrite(before, exists)).toEqual({
			content: [
				`import {url} from '#lib/kit/paths.js';`,
				`import {Button} from '#ui/button/index.js';`,
				`import * as Card from '#ui/card/index.js';`,
				`import {x} from '#lib/deployments';`,
				`// see #lib/kit/paths.js and #lib/Head.svelte`,
				`import {MAIN_PAGE} from '#app-specific';`,
			].join('\n'),
			unresolved: [],
		});
	});

	it('reads each specifier to its own closing quote, two on a line', () => {
		expect(
			rewrite(`['$lib/kit/paths', '$lib/Head.svelte']`, exists).content,
		).toBe(`['#lib/kit/paths.js', '#lib/Head.svelte']`);
	});

	it('leaves alone what is not one of the aliases', () => {
		const untouched = [
			`import {page} from '$app/state';`,
			`import {x} from '$libs/thing';`,
			`import {y} from '$uikit';`,
			`a regex's \\$lib/shadcn and a word$lib`,
			`import {z} from '$app-specific/sub';`,
		].join('\n');
		expect(rewrite(untouched, exists)).toEqual({
			content: untouched,
			unresolved: [],
		});
	});

	it('rewrites the aliases written bare in prose: comments, strings, template text', () => {
		const isDirectory = (alias: string, subpath: string) =>
			alias === '$lib' && subpath === 'shadcn';
		expect(
			rewrite(
				[
					'it(`keeps $lib/shadcn out of core/`, () => {});',
					"const m = `these import $lib/shadcn from core/. Import it from $ui ${'instead'} of $lib/shadcn`;",
					'// see $lib/kit/paths.',
					'/* (and $lib, with $ui/button, or $app-specific) */',
				].join('\n'),
				exists,
				isDirectory,
			),
		).toEqual({
			content: [
				'it(`keeps #lib/shadcn out of core/`, () => {});',
				"const m = `these import #lib/shadcn from core/. Import it from #ui ${'instead'} of #lib/shadcn`;",
				'// see #lib/kit/paths.js.',
				'/* (and #lib, with #ui/button/index.js, or #app-specific) */',
			].join('\n'),
			unresolved: [],
		});
	});

	it('never rewrites code, where $ui and $lib are identifiers (a store value)', () => {
		// conquest-demo's own lines (web/src/lib/game/stores/current-game.ts,
		// ui-adapter/map.ts, ui-adapter/shell.ts): `#ui` there is a private name
		const code = [
			'diplomacyUI.subscribe(($ui) => {',
			'\tif ($ui.to !== null) shellUI.openComms();',
			'});',
			'const planningFocus = derived([game, planningUI], ([$game, $ui]) => ({',
			'\tselectedPlanetId: $ui.selectedPlanetId,',
			'}));',
			'const x = {ui: $ui, $ui, lib: {$lib}};',
			'const $lib = 1, ratio = $ui/count;',
			'const re = /[\'"]$lib\/x/;',
			'const t = `${$ui.name} and ${f(`${$lib}`)}`;',
		].join('\n');
		expect(rewrite(code, exists)).toEqual({content: code, unresolved: []});
		expect(
			rewrite(
				'<script>\n\tconst a = $ui.x; // $ui/button\n</script>\n<p>{$ui.x}</p>\n<!-- $lib/kit/paths -->',
				exists,
				() => false,
				'svelte',
			).content,
		).toBe(
			'<script>\n\tconst a = $ui.x; // #ui/button/index.js\n</script>\n<p>{$ui.x}</p>\n<!-- #lib/kit/paths.js -->',
		);
	});

	it('reads a regex after a keyword as code, quotes and all', () => {
		for (const keyword of [
			'return',
			'typeof',
			'case',
			'in',
			'of',
			'void',
			'await',
			'yield',
			'delete',
			'instanceof',
			'new',
			'throw',
			'else',
			'do',
		]) {
			const code = `${keyword} /'/.test(s) ? $ui : $lib; // $lib/kit/paths`;
			expect(rewrite(code, exists).content).toBe(
				`${keyword} /'/.test(s) ? $ui : $lib; // #lib/kit/paths.js`,
			);
		}
	});

	it('leaves code alone after a quote that does not close on its line', () => {
		// a regex the scan cannot tell from a division: `x = a /'/; f($ui)`
		const code =
			"const r = (a) /'/.test(s) ? $ui : $lib;\nconst t = '$ui is prose';";
		expect(rewrite(code, exists).content).toBe(
			"const r = (a) /'/.test(s) ? $ui : $lib;\nconst t = '#ui is prose';",
		);
	});

	it('rewrites Markdown prose but not its code blocks', () => {
		const md = [
			'use $lib/kit/paths',
			'```ts',
			'ui.subscribe(($ui) => $ui.x);',
			'```',
			'~~~ts',
			'const b = $ui.y;',
			'```',
			'still code: $lib.z',
			'~~~',
			'',
			'    const c = $ui.z;',
			'\tconst d = $lib.w;',
			'and $lib/kit/paths again',
		].join('\n');
		expect(rewrite(md, exists, () => false, 'md').content).toBe(
			md
				.replace('use $lib/kit/paths', 'use #lib/kit/paths.js')
				.replace('and $lib/kit/paths again', 'and #lib/kit/paths.js again'),
		);
	});

	it('keeps a directory named in prose, and reports a specifier with no file', () => {
		const isDirectory = (alias: string, subpath: string) =>
			alias === '$lib' && subpath === 'kit';
		expect(
			rewrite('`$lib/kit` `$lib/core/` `$lib/gone`', exists, isDirectory),
		).toEqual({
			content: '`#lib/kit` `#lib/core/` `#lib/gone`',
			unresolved: ['$lib/gone'],
		});
	});

	it('changes nothing the second time', () => {
		const once = rewrite(
			`import {url} from '$lib/kit/paths';\nimport {Button} from '$ui/button';`,
			exists,
		).content;
		expect(rewrite(once, exists).content).toBe(once);
	});
});

describe('the script on a repo', () => {
	const made: string[] = [];
	afterEach(() => {
		for (const dir of made.splice(0))
			rmSync(dir, {recursive: true, force: true});
	});

	function repo(tree: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), 'subpath-imports-'));
		made.push(dir);
		for (const [path, content] of Object.entries(tree)) {
			mkdirSync(dirname(join(dir, path)), {recursive: true});
			writeFileSync(join(dir, path), content);
		}
		const git = (...args: string[]) =>
			expect(spawnSync('git', args, {cwd: dir}).status).toBe(0);
		git('init', '-q');
		git('add', '-A');
		return dir;
	}

	function run(dir: string, ...args: string[]) {
		return spawnSync('node', [SCRIPT, ...args], {cwd: dir, encoding: 'utf8'});
	}

	it('rewrites tracked web sources only, on the targets it is given', () => {
		const dir = repo({
			'web/src/lib/index.ts': `export * from '$lib/a';\n`,
			'web/src/lib/a.ts': `export const a = 1;\n`,
			'web/src/lib/repaint/button/index.ts': `export const b = 1;\n`,
			'web/src/routes/+page.svelte': `<script>import {b} from '$ui/button';</script>\n`,
			'web/README.md': 'see `$lib/a`\n',
			'web/package.json': `{"x": "$lib/a"}\n`,
			'scripts/other.ts': `import '$lib/a';\n`,
		});
		const result = run(dir, '--target', '$ui=web/src/lib/repaint');
		expect(result.status).toBe(0);
		const read = (p: string) => readFileSync(join(dir, p), 'utf8');
		expect(read('web/src/lib/index.ts')).toBe(`export * from '#lib/a.js';\n`);
		expect(read('web/src/routes/+page.svelte')).toBe(
			`<script>import {b} from '#ui/button/index.js';</script>\n`,
		);
		expect(read('web/README.md')).toBe('see `#lib/a.js`\n');
		// not a .ts, .js, .svelte or .md, and not under web/: left alone
		expect(read('web/package.json')).toBe(`{"x": "$lib/a"}\n`);
		expect(read('scripts/other.ts')).toBe(`import '$lib/a';\n`);

		// a second run finds nothing left to do
		expect(run(dir).stdout).toContain('0 file(s), 0 unresolved');
	});

	it('writes nothing on a dry run', () => {
		const dir = repo({
			'web/src/lib/index.ts': `export * from '$lib/a';\n`,
			'web/src/lib/a.ts': `export const a = 1;\n`,
		});
		const result = run(dir, '--dry-run');
		expect(result.stdout).toContain('would rewrite web/src/lib/index.ts');
		expect(readFileSync(join(dir, 'web/src/lib/index.ts'), 'utf8')).toBe(
			`export * from '$lib/a';\n`,
		);
	});
});
