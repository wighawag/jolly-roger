#!/usr/bin/env node
/**
 * Rewrite this tree's SvelteKit aliases into subpath imports, in place:
 * `$lib` to `#lib`, `$ui/` to `#ui/` and `$app-specific` to `#app-specific`,
 * each specifier with the extension of the file that exists.
 *
 * ## Why a script of the tree's own, and why before a merge
 *
 * SvelteKit 3 deprecates `kit.alias` and replaces `$lib` with a `#lib` subpath
 * import declared in `web/package.json`, written with its file's extension
 * (`#lib/core/utils/web/path.ts`). `sv migrate sveltekit-3`'s `lib-alias` task
 * does the `$lib` half, but it also rewrites `package.json` and `tsconfig.json`
 * every time it runs, and it knows neither `$ui` nor `$app-specific`, which
 * this tree declares below the root (template-svelte-shadcn, jolly-roger).
 *
 * Every node of the tree runs this on its OWN tree first, as its own commit,
 * and only then merges its stem's head, which ran it too. Both sides of the
 * merge then carry the same rewrite, which merges clean, so only the real
 * changes conflict. Rewriting at the root alone would leave every descendant
 * to resolve hundreds of conflicting `$lib` lines by hand.
 *
 * ## The rule
 *
 * `sv`'s rule, with its specifier pattern narrowed to one quoted string: a
 * specifier starting with one of the aliases, directly after a quote or a
 * backtick and ending at the next one. So imports, `import()` and prose in
 * backticks are all rewritten, which keeps the docs saying what the code does.
 * Then, beyond `sv`, the same aliases written bare (in prose, or mid-string in
 * a message), so no text is left naming a specifier that no longer resolves.
 * A subpath with no extension gets the one of the file that exists, tried in
 * `sv`'s order (`.ts`, `.js`, `/index.ts`, `/index.js`); a subpath ending in
 * `.js` whose file is `.ts` is given `.ts`, since an app's sources are `.ts`
 * and nothing compiles them to `.js` under that name. A subpath that names no
 * file is left without an extension and reported, rather than guessed; one
 * naming a directory (in prose: `$lib/kit`, `$lib/core/`) is kept as it is.
 *
 * Only files git tracks under `web/` with `.ts`, `.js`, `.svelte` or `.md` are
 * read (so never `node_modules`, a build or a generated file), but for
 * `web/svelte.config.js`, whose `alias` keys are names the merge deletes. A file
 * containing `@subpath-imports-ignore-file` is skipped: the test of this
 * script, whose fixtures are the old specifiers on purpose. Running it twice
 * changes nothing the second time.
 *
 * ## Usage
 *
 *   node scripts/subpath-imports.mjs [--dry-run] [--target <alias>=<dir>]...
 *
 * from the repo's root. The targets default to the tree's (`$lib` is
 * `web/src/lib`, `$ui` is `web/src/lib/shadcn/ui`); a node that points an
 * alias elsewhere says so, as conquest-demo does for `$ui`:
 * `--target '$ui=web/src/lib/conquest-repaint'`. It prints each file it
 * rewrote (or would) and each specifier it could not resolve, and exits 0.
 */
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

/** The marker that keeps a file out of the rewrite. */
export const IGNORE_MARKER = '@subpath-imports-ignore-file';

/**
 * The aliases, each with the subpath import it becomes and whether it takes a
 * subpath (`$app-specific` names one module, the others a directory).
 * @type {ReadonlyArray<{from: string, to: string, subpaths: boolean}>}
 */
export const ALIASES = [
	{from: '$lib', to: '#lib', subpaths: true},
	{from: '$ui', to: '#ui', subpaths: true},
	{from: '$app-specific', to: '#app-specific', subpaths: false},
];

/** The directories the aliases point at, relative to the repo's root. */
export const DEFAULT_TARGETS = {
	$lib: 'web/src/lib',
	$ui: 'web/src/lib/shadcn/ui',
};

/** Tried in this order on a subpath with no extension, as `sv` does. */
const ENDINGS = ['.ts', '.js', '/index.ts', '/index.js'];

const EXTENSIONS = /\.(ts|js|svelte|md)$/;

/**
 * `"$lib"`, `'$lib/x/y'`, `` `$ui/button` ``, `'$app-specific'`: an alias
 * right after an opening quote, its subpath up to the closing one. `$ui` and
 * `$app-specific` must not be read as a `$lib`-like prefix of something
 * longer (`$uix`), hence the explicit end: a slash or the closing quote.
 */
const SPECIFIER =
	/(?<=['"`])(\$lib|\$ui|\$app-specific)(?:\/([^'"`\s]*))?(?=['"`])/g;

/**
 * The same alias written bare, in prose or inside a longer string (`these
 * import $lib/shadcn from core/`, `// see $lib/kit/paths.ts.`), which `sv`
 * leaves and which would then tell a reader the old specifier. Not after a
 * word character, a backslash (a regex's `\$lib`), `$`, `#`, a quote (the rule
 * above), `/`, `.` or `-`; its subpath is path characters ending in one that
 * cannot be sentence punctuation, so a trailing `.` or `,` stays outside. Not
 * before a `:`, which makes it an object key (`$ui: 'src/lib/...'` in a config
 * shown in prose), not a specifier.
 */
const BARE =
	/(?<![\w\\$#'"`/.-])(\$lib|\$ui|\$app-specific)(?:\/([\w.*@[\]/-]*[\w*\]/]))?(?![\w:-])/g;

/**
 * The specifier a subpath becomes: its extension made the existing file's.
 * @param {string} subpath what follows the alias and its slash
 * @param {(subpath: string) => boolean} exists whether `<target>/<subpath>` is a file
 * @returns {string | undefined} the subpath to write, or undefined if no file matches
 */
export function withExtension(subpath, exists) {
	if (exists(subpath)) return subpath;
	if (subpath.endsWith('.js')) {
		const ts = subpath.slice(0, -'.js'.length) + '.ts';
		if (exists(ts)) return ts;
		return undefined;
	}
	for (const ending of ENDINGS) {
		if (exists(subpath + ending)) return subpath + ending;
	}
	return undefined;
}

/**
 * Rewrite one file's content.
 * @param {string} content
 * @param {(alias: string, subpath: string) => boolean} exists whether the alias' target has that file
 * @param {(alias: string, subpath: string) => boolean} [isDirectory] whether it has that directory
 * @returns {{content: string, unresolved: string[]}}
 */
export function rewrite(content, exists, isDirectory = () => false) {
	/** @type {string[]} */
	const unresolved = [];
	/** @param {string} match @param {string} alias @param {string | undefined} subpath */
	const replace = (match, alias, subpath) => {
		const spec = ALIASES.find((a) => a.from === alias);
		if (!spec) return match;
		if (subpath === undefined) return spec.to;
		if (!spec.subpaths) return match; // `$app-specific/x` is not this tree's
		// a directory, named in prose (`$lib/core/`): there is no file to find
		if (subpath === '' || subpath.endsWith('/')) return `${spec.to}/${subpath}`;
		const resolved = withExtension(subpath, (p) => exists(alias, p));
		if (resolved === undefined) {
			// a directory with no index, named in prose (`$lib/kit`)
			if (!isDirectory(alias, subpath)) unresolved.push(match);
			return `${spec.to}/${subpath}`;
		}
		return `${spec.to}/${resolved}`;
	};
	const out = content.replace(SPECIFIER, replace).replace(BARE, replace);
	return {content: out, unresolved};
}

/**
 * Rewrite every tracked `web/` source of the repo at `root`.
 * @param {string} root the repo's root
 * @param {{dryRun?: boolean, targets?: Record<string, string>}} [options]
 * @returns {{changed: string[], unresolved: Array<{file: string, specifier: string}>}}
 */
export function rewriteRepo(root, options = {}) {
	const targets = {...DEFAULT_TARGETS, ...(options.targets ?? {})};
	const files = execFileSync('git', ['ls-files', '-z', '--', 'web'], {
		cwd: root,
		encoding: 'utf8',
	})
		.split('\0')
		.filter((f) => EXTENSIONS.test(f));
	/** @param {string} alias @param {string} subpath */
	const exists = (alias, subpath) => {
		const dir = /** @type {Record<string, string>} */ (targets)[alias];
		if (!dir) return false;
		const path = join(root, dir, subpath);
		return existsSync(path) && statSync(path).isFile();
	};
	/** @param {string} alias @param {string} subpath */
	const isDirectory = (alias, subpath) => {
		const dir = /** @type {Record<string, string>} */ (targets)[alias];
		if (!dir) return false;
		const path = join(root, dir, subpath);
		return existsSync(path) && statSync(path).isDirectory();
	};
	/** @type {string[]} */
	const changed = [];
	/** @type {Array<{file: string, specifier: string}>} */
	const unresolved = [];
	for (const file of files) {
		const path = join(root, file);
		if (!existsSync(path)) continue; // deleted in the working tree
		const before = readFileSync(path, 'utf8');
		if (before.includes(IGNORE_MARKER)) continue;
		// SvelteKit 2's config, whose `alias` keys are names, not specifiers:
		// SvelteKit 3 has no such file, and the merge of the stem's deletes it
		if (file === 'web/svelte.config.js') continue;
		const after = rewrite(before, exists, isDirectory);
		for (const specifier of after.unresolved)
			unresolved.push({file, specifier});
		if (after.content !== before) {
			changed.push(file);
			if (!options.dryRun) writeFileSync(path, after.content);
		}
	}
	return {changed, unresolved};
}

/** @param {string[]} argv */
function parseArgs(argv) {
	/** @type {Record<string, string>} */
	const targets = {};
	let dryRun = false;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--dry-run') dryRun = true;
		else if (arg === '--target') {
			const value = argv[++i] ?? '';
			const at = value.indexOf('=');
			if (at <= 0)
				throw new Error(`--target wants <alias>=<dir>, got "${value}"`);
			targets[value.slice(0, at)] = value.slice(at + 1);
		} else throw new Error(`unknown argument "${arg}"`);
	}
	return {dryRun, targets};
}

if (
	process.argv[1] &&
	resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	const {dryRun, targets} = parseArgs(process.argv.slice(2));
	const {changed, unresolved} = rewriteRepo(process.cwd(), {
		dryRun,
		targets,
	});
	for (const file of changed)
		console.log(`${dryRun ? 'would rewrite' : 'rewrote'} ${file}`);
	for (const {file, specifier} of unresolved) {
		console.warn(
			`unresolved ${specifier} in ${file}: no file, left without an extension`,
		);
	}
	console.log(`${changed.length} file(s), ${unresolved.length} unresolved`);
}
