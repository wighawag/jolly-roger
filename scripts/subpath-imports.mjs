#!/usr/bin/env node
/**
 * Rewrite this tree's SvelteKit aliases into subpath imports, in place:
 * `$lib` to `#lib`, `$ui/` to `#ui/` and `$app-specific` to `#app-specific`,
 * each specifier with its extension in the `.js` form SvelteKit documents
 * (`#lib/foo.js` for `src/lib/foo.ts`).
 *
 * ## Why a script of the tree's own, and why before a merge
 *
 * SvelteKit 3 deprecates `kit.alias` and replaces `$lib` with a `#lib` subpath
 * import declared in `web/package.json`, written with an extension, which its
 * docs give in the `.js` form whatever the source is (`#lib/core/utils/web/path.js`
 * for `path.ts`: TypeScript and Vite map it to the `.ts` file, as they do for
 * a relative import). `sv migrate sveltekit-3`'s `lib-alias` task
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
 * Then, beyond `sv`, the same aliases written bare in PROSE (comments, the
 * text of strings and template literals, Markdown outside code blocks), so no
 * text is left naming a specifier that no longer resolves; never in code,
 * where `$ui` and `$lib` are identifiers (`mapProse`).
 * A subpath with no extension gets the one of the file that exists, tried in
 * `sv`'s order (`.ts`, `.js`, `/index.ts`, `/index.js`), a `.ts` written as
 * `.js` (decided by the user on 2026-12-01: "Switch to .js"); a subpath that
 * names a `.ts` file is given `.js`; any other extension that names a file
 * (`.svelte`, `.json`, `.md`) stays. A `$` subpath that names no file is left
 * without an extension and reported, rather than guessed; one naming a
 * directory (in prose: `$lib/kit`, `$lib/core/`) is kept as it is. A specifier
 * already in the `#` form is normalised the same way (`#lib/foo.ts`, as an
 * earlier run of this script wrote, becomes `#lib/foo.js`), and left as it is
 * when it names no file.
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

/** `foo.ts` as SvelteKit writes its specifier: `foo.js`. */
const asJs = (/** @type {string} */ path) =>
	path.endsWith('.ts') ? path.slice(0, -'.ts'.length) + '.js' : path;

const EXTENSIONS = /\.(ts|js|svelte|md)$/;

/**
 * `"$lib"`, `'$lib/x/y'`, `` `$ui/button` ``, `'$app-specific'`: an alias
 * right after an opening quote, its subpath up to the closing one. `$ui` and
 * `$app-specific` must not be read as a `$lib`-like prefix of something
 * longer (`$uix`), hence the explicit end: a slash or the closing quote.
 */
const SPECIFIER =
	/(?<=['"`])([$#](?:lib|ui|app-specific))(?:\/([^'"`\s]*))?(?=['"`])/g;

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
	/(?<![\w\\$#'"`/.-])([$#](?:lib|ui|app-specific))(?:\/([\w.*@[\]/-]*[\w*\]/]))?(?![\w:-])/g;

/** After these, a `/` starts a regex literal, not a division. */
const KEYWORDS_BEFORE_REGEX = new Set([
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
]);

/**
 * The identifier ending right before `at` (blanks skipped), or '' if the
 * code before it ends in anything else.
 * @param {string} text
 * @param {number} at
 */
function wordBefore(text, at) {
	let end = at;
	while (end > 0 && /\s/.test(text[end - 1])) end--;
	let begin = end;
	while (begin > 0 && /[\w$]/.test(text[begin - 1])) begin--;
	return text.slice(begin, end);
}

/**
 * Apply `fn` to the PROSE of `text` only, leaving its code as it is: in
 * JavaScript and TypeScript the comments and the text of string and template
 * literals (not a template's `${...}`), in a `.svelte` file the same inside its
 * `<script>` blocks and the `<!-- -->` comments of its markup, in Markdown
 * everything outside code blocks (fenced by ``` or ~~~, or indented).
 *
 * WHY. A bare alias is only ever prose: in code, `$ui` and `$lib` are
 * identifiers (a Svelte store's value is conventionally `$ui`, as in
 * `ui.subscribe(($ui) => ...)` or a template's `{$ui.x}`), and `#ui` there is a
 * private name, a syntax error. The scan is a lexer's first pass, not a parser:
 * a regex literal is recognised by what precedes its `/` (a punctuator, or a
 * keyword such as `return` or `typeof`), and what it is unsure of is treated as
 * code, which this leaves alone: a quoted string that does not close on its
 * line, and in Markdown any fenced or indented block.
 * @param {string} text
 * @param {'code' | 'svelte' | 'md'} kind
 * @param {(prose: string) => string} fn
 * @returns {string}
 */
export function mapProse(text, kind, fn) {
	if (kind === 'md') {
		// line by line: a fenced block (``` or ~~~, closed by a fence of the same
		// character at least as long) and an indented line (4 spaces or a tab,
		// an indented code block, or a list's nested content, left alone either
		// way) are code
		/** @type {{char: string, length: number} | undefined} */
		let fence;
		return text
			.split('\n')
			.map((line) => {
				const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
				if (fence) {
					if (
						marker &&
						marker[1][0] === fence.char &&
						marker[1].length >= fence.length &&
						/^ {0,3}[`~]+\s*$/.test(line)
					) {
						fence = undefined;
					}
					return line;
				}
				if (marker) {
					fence = {char: marker[1][0], length: marker[1].length};
					return line;
				}
				if (/^( {4}|\t)/.test(line)) return line;
				return fn(line);
			})
			.join('\n');
	}
	if (kind === 'svelte') {
		return text
			.split(/(<script\b[^>]*>[\s\S]*?<\/script\s*>)/)
			.map((part, i) => {
				if (i % 2 === 1) {
					const open = part.indexOf('>') + 1;
					const close = part.lastIndexOf('</script');
					return (
						part.slice(0, open) +
						mapProse(part.slice(open, close), 'code', fn) +
						part.slice(close)
					);
				}
				return part.replace(/<!--[\s\S]*?-->/g, (comment) => fn(comment));
			})
			.join('');
	}
	let out = '';
	let i = 0;
	let start = 0; // where the current code run began
	/** @type {number[]} brace depths of the `${` that opened each template expression */
	const templates = [];
	let depth = 0;
	/** the last character of code that is not blank: says whether `/` opens a regex */
	let last = '';
	/** @param {number} to */
	const flushCode = (to) => {
		out += text.slice(start, to);
	};
	while (i < text.length) {
		const c = text[i];
		const next = text[i + 1];
		if (c === '/' && next === '/') {
			flushCode(i);
			let end = text.indexOf('\n', i);
			if (end < 0) end = text.length;
			out += fn(text.slice(i, end));
			i = start = end;
			continue;
		}
		if (c === '/' && next === '*') {
			flushCode(i);
			let end = text.indexOf('*/', i + 2);
			end = end < 0 ? text.length : end + 2;
			out += fn(text.slice(i, end));
			i = start = end;
			continue;
		}
		if (
			c === '/' &&
			(last === '' ||
				/[(,=:[!&|?{};+\-*%<>~^]/.test(last) ||
				KEYWORDS_BEFORE_REGEX.has(wordBefore(text, i)))
		) {
			// a regex literal: skip it whole, as code
			let j = i + 1;
			let inClass = false;
			while (j < text.length && text[j] !== '\n') {
				if (text[j] === '\\') j++;
				else if (text[j] === '[') inClass = true;
				else if (text[j] === ']') inClass = false;
				else if (text[j] === '/' && !inClass) break;
				j++;
			}
			i = j + 1;
			last = '/';
			continue;
		}
		if (c === "'" || c === '"' || c === '`') {
			flushCode(i + 1);
			let j = i + 1;
			while (j < text.length && text[j] !== c) {
				if (text[j] === '\\') j++;
				else if (c === '`' && text[j] === '$' && text[j + 1] === '{') break;
				else if (c !== '`' && text[j] === '\n') break;
				j++;
			}
			if (c !== '`' && (j >= text.length || text[j] === '\n')) {
				// a quote that does not close on its line is not a string this
				// scan understands (a quote in a regex it did not recognise, say):
				// the rest of the line is code, left as it is
				out += text.slice(i + 1, j);
				i = start = j;
				last = c;
				continue;
			}
			out += fn(text.slice(i + 1, j));
			if (c === '`' && text[j] === '$') {
				templates.push(depth);
				out += '${';
				depth++;
				i = start = j + 2;
				last = '{';
				continue;
			}
			i = start = j;
			// the closing quote is code again
			out += text.slice(j, j + 1);
			i = start = j + 1;
			last = c;
			continue;
		}
		if (c === '{') depth++;
		if (c === '}') {
			depth--;
			if (templates.length > 0 && templates[templates.length - 1] === depth) {
				// back into the template's text
				templates.pop();
				flushCode(i + 1);
				let j = i + 1;
				while (j < text.length && text[j] !== '`') {
					if (text[j] === '\\') j++;
					else if (text[j] === '$' && text[j + 1] === '{') break;
					j++;
				}
				out += fn(text.slice(i + 1, j));
				if (text[j] === '$') {
					templates.push(depth);
					out += '${';
					depth++;
					i = start = j + 2;
					last = '{';
					continue;
				}
				out += text.slice(j, j + 1);
				i = start = j + 1;
				last = '`';
				continue;
			}
		}
		if (!/\s/.test(c)) last = c;
		i++;
	}
	flushCode(text.length);
	return out;
}

/**
 * The specifier a subpath becomes: the extension of the file it names, a
 * `.ts` written `.js`.
 * @param {string} subpath what follows the alias and its slash
 * @param {(subpath: string) => boolean} exists whether `<target>/<subpath>` is a file
 * @returns {string | undefined} the subpath to write, or undefined if no file matches
 */
export function withExtension(subpath, exists) {
	if (subpath.endsWith('.ts') && exists(subpath)) return asJs(subpath);
	if (subpath.endsWith('.js')) {
		const ts = subpath.slice(0, -'.js'.length) + '.ts';
		if (exists(subpath) || exists(ts)) return subpath;
		return undefined;
	}
	if (exists(subpath)) return subpath;
	for (const ending of ENDINGS) {
		if (exists(subpath + ending)) return asJs(subpath + ending);
	}
	return undefined;
}

/**
 * Rewrite one file's content.
 * @param {string} content
 * @param {(alias: string, subpath: string) => boolean} exists whether the alias' target has that file
 * @param {(alias: string, subpath: string) => boolean} [isDirectory] whether it has that directory
 * @param {'code' | 'svelte' | 'md'} [kind] what the content is, which says where its prose is
 * @returns {{content: string, unresolved: string[]}}
 */
export function rewrite(
	content,
	exists,
	isDirectory = () => false,
	kind = 'code',
) {
	/** @type {string[]} */
	const unresolved = [];
	/** @param {string} match @param {string} written @param {string | undefined} subpath */
	const replace = (match, written, subpath) => {
		// `#lib` (already migrated) is looked up as `$lib`, its target's name
		const alias = '$' + written.slice(1);
		const migrated = written[0] === '#';
		const spec = ALIASES.find((a) => a.from === alias);
		if (!spec) return match;
		if (subpath === undefined) return spec.to;
		if (!spec.subpaths) return match; // `$app-specific/x` is not this tree's
		// a directory, named in prose (`$lib/core/`): there is no file to find
		if (subpath === '' || subpath.endsWith('/')) return `${spec.to}/${subpath}`;
		const resolved = withExtension(subpath, (p) => exists(alias, p));
		if (resolved === undefined) {
			if (migrated) return match; // not one this script wrote: left alone
			// a directory with no index, named in prose (`$lib/kit`)
			if (!isDirectory(alias, subpath)) unresolved.push(match);
			return `${spec.to}/${subpath}`;
		}
		return `${spec.to}/${resolved}`;
	};
	const out = mapProse(content.replace(SPECIFIER, replace), kind, (prose) =>
		prose.replace(BARE, replace),
	);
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
		const kind = file.endsWith('.md')
			? 'md'
			: file.endsWith('.svelte')
				? 'svelte'
				: 'code';
		const after = rewrite(before, exists, isDirectory, kind);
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
