#!/usr/bin/env node
/**
 * Does every pane of the dev stack run through grun, with no pnpm process left
 * alive behind it?
 *
 * ## Why grun
 *
 * `pnpm run <script>` keeps a Node process (about 145 MB RSS, and pnpm 11 adds
 * two `sh` of its own) alive for as long as the script runs, and a root script
 * that delegates to a package (`pnpm run --filter ./contracts node:local`)
 * keeps two. With a dozen long-running panes that is most of the stack's idle
 * memory. grun (the `ghostrun` package, a root devDependency) sets up what
 * pnpm would (PATH, the `npm_package_*` variables, pre and post scripts), then
 * replaces itself with the script's command; a root script that only
 * delegates through pnpm is resolved by grun itself. A watcher's re-run
 * (`as-soon ... grun compile`) also starts in a tenth of the time.
 *
 * ## What it reports
 *
 * For every pane of every tracked `.kdl` layout (its folder is the nearest
 * folder up with a `package.json`, so `dev/zellij.kdl` runs at the root and
 * `contracts/zellij.kdl` in `contracts`):
 *
 *   - a pane whose command is `pnpm`, or whose `ldrun` / `bash -c` command
 *     line starts pnpm;
 *   - in the scripts a pane reaches through grun, followed down (through
 *     `ldenv` / `ldrun` and their `~~` sequences, `as-soon`'s command,
 *     `expand-vars`, and each `grun <script>`), any pnpm: as the long-lived
 *     command (`ldenv ... pnpm as-soon`), a watcher's re-run (`as-soon ... pnpm
 *     compile`, which becomes `grun compile`) or in front of a binary
 *     (`expand-vars pnpm hardhat`: inside a script the package's
 *     `node_modules/.bin` is already in PATH, so the binary runs as is);
 *   - a `grun <script>` naming no script of its package.
 *
 * A script line that is exactly a pnpm delegation (`pnpm [run] [--filter
 * ./x | -C x | --dir x] [run] <script> [plain args]`, no quote, escape or
 * other shell syntax, `--filter` only at the workspace root) is what grun
 * resolves itself (ghostrun's spec, D7), so it is followed, not reported.
 * Anything else with pnpm in it would start pnpm.
 *
 * `grun` itself comes from the root's `node_modules/.bin`, which `pnpm start`
 * and `localup start` put in the panes' PATH (and pnpm or grun in every
 * script's); `contracts` declares `ghostrun` too, since its watchers run it.
 *
 * Run it from the repository root: `node scripts/check-dev-panes.mjs`. It
 * exits 1 with one line per problem. `web/test/dev-panes.test.ts` runs it on
 * fixtures and on this repository.
 */
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {join, posix} from 'node:path';
import {fileURLToPath} from 'node:url';

/** ldenv / ldrun options that take a value. */
const LDENV_VALUE_OPTIONS = new Set([
	'-d',
	'-m',
	'-n',
	'-f',
	'-p',
	'-P',
	'--mode',
	'--default-mode',
	'--prefix',
	'--folder',
	'--env-file',
]);

/** pnpm commands, which `pnpm <name>` runs instead of a script of that name. */
const PNPM_COMMANDS = new Set(
	(
		'add i install update up remove rm uninstall link unlink import rebuild rb prune fetch ' +
		'audit list ls outdated why licenses exec dlx create publish pack deploy patch patch-commit ' +
		'store env setup init config get set bin root cache doctor self-update server test t'
	).split(' '),
);

const MAX_DEPTH = 16;

/**
 * Splits a shell line into commands (`&&`, `||`, `;`, `|`), each a list of
 * words with their quotes removed. ldenv's `~~` is a word here: it is a
 * sequence only for ldenv and ldrun, which split their own arguments on it.
 * @param {string} line
 * @returns {string[][]}
 */
export function commands(line) {
	/** @type {string[][]} */
	const out = [[]];
	let word = '';
	let inWord = false;
	let i = 0;
	const end = () => {
		if (inWord) out[out.length - 1].push(word);
		word = '';
		inWord = false;
	};
	while (i < line.length) {
		const c = line[i];
		if (c === "'" || c === '"') {
			const close = line.indexOf(c, i + 1);
			const stop = close < 0 ? line.length : close;
			word += line.slice(i + 1, stop);
			inWord = true;
			i = stop + 1;
		} else if (c === '\\' && i + 1 < line.length) {
			word += line[i + 1];
			inWord = true;
			i += 2;
		} else if (/\s/.test(c)) {
			end();
			i++;
		} else {
			const op = ['&&', '||', ';', '|'].find((o) => line.startsWith(o, i));
			if (op) {
				end();
				out.push([]);
				i += op.length;
			} else {
				word += c;
				inWord = true;
				i++;
			}
		}
	}
	end();
	return out.filter((words) => words.length > 0);
}

/**
 * The panes of a zellij layout: name, command, arguments and line.
 * @param {string} text
 * @returns {{name: string, command: string, args: string[], line: number}[]}
 */
export function panes(text) {
	const lines = text.split('\n');
	/** @type {{name: string, command: string, args: string[], line: number}[]} */
	const found = [];
	lines.forEach((line, index) => {
		// a `//` line or a `/-` node is commented out in KDL
		if (/^\s*(\/\/|\/-)/.test(line)) return;
		const command = /\bpane\b[^{]*\bcommand="([^"]*)"/.exec(line);
		if (!command) return;
		const name = /\bname="([^"]*)"/.exec(line)?.[1] ?? '';
		/** @type {string[]} */
		let args = [];
		for (let j = index + 1; j < lines.length; j++) {
			if (/^\s*args\b/.test(lines[j])) {
				args = [...lines[j].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) =>
					m[1].replace(/\\(.)/g, '$1'),
				);
				break;
			}
			if (/\bpane\b|^\s*}/.test(lines[j])) break;
		}
		found.push({name, command: command[1], args, line: index + 1});
	});
	return found;
}

/**
 * @param {{files: string[], read: (file: string) => string}} repo
 * @returns {string[]}
 */
export function checkDevPanes({files, read}) {
	/** @type {Map<string, Record<string, string>>} */
	const packages = new Map();
	for (const file of files) {
		if (file !== 'package.json' && !file.endsWith('/package.json')) continue;
		if (file.split('/').includes('node_modules')) continue;
		const dir = posix.dirname(file) === '.' ? '' : posix.dirname(file);
		packages.set(dir, JSON.parse(read(file)).scripts ?? {});
	}
	/** @param {string} dir */
	const label = (dir) => (dir === '' ? 'the root package' : dir);
	/** @param {string} dir */
	const packageOf = (dir) => {
		let at = dir;
		for (;;) {
			if (packages.has(at)) return at;
			if (at === '') return '';
			at = posix.dirname(at) === '.' ? '' : posix.dirname(at);
		}
	};
	/**
	 * @param {string} from
	 * @param {string} path
	 */
	const resolve = (from, path) => {
		const joined = posix.normalize(posix.join(from === '' ? '.' : from, path));
		return joined === '.' ? '' : joined.replace(/\/$/, '');
	};

	/** @type {string[]} */
	const problems = [];

	/**
	 * `pnpm [run] [--filter ./x | -C x] [run] <script> [args]`, as grun resolves it.
	 * @param {string[]} words
	 * @param {string} pkg
	 * @returns {{target: string, script: string} | undefined}
	 */
	const delegation = (words, pkg) => {
		let i = 1;
		let run = false;
		if (words[i] === 'run') {
			run = true;
			i++;
		}
		let target = pkg;
		if (words[i] === '--filter') {
			if (pkg !== '' || !words[i + 1]?.startsWith('.')) return undefined;
			target = resolve(pkg, words[i + 1]);
			i += 2;
		} else if (['-C', '--dir'].includes(words[i])) {
			if (!words[i + 1]) return undefined;
			target = resolve(pkg, words[i + 1]);
			i += 2;
		}
		if (!run && words[i] === 'run') {
			run = true;
			i++;
		}
		const script = words[i];
		if (!script || script.startsWith('-')) return undefined;
		if (!run && PNPM_COMMANDS.has(script)) return undefined;
		if (words.slice(i + 1).some((word) => /^-/.test(word) && word !== '--'))
			return undefined;
		if (!packages.get(target)?.[script]) return undefined;
		return {target, script};
	};

	/**
	 * @param {string} line
	 * @param {string} pkg
	 * @param {string} where
	 * @param {number} depth
	 */
	const checkLine = (line, pkg, where, depth) => {
		if (depth > MAX_DEPTH) return;
		const list = commands(line);
		// grun resolves only a plain delegation: quotes, escapes or other shell syntax send it to sh
		if (
			list.length === 1 &&
			list[0][0] === 'pnpm' &&
			!/['"\\$`*?(){}<>]/.test(line)
		) {
			const elided = delegation(list[0], pkg);
			if (elided) {
				runScript(elided.target, elided.script, where, depth);
				return;
			}
		}
		for (const words of list) checkCommand(words, pkg, where, depth);
	};

	/**
	 * @param {string} pkg
	 * @param {string} script
	 * @param {string} where
	 * @param {number} depth
	 */
	const runScript = (pkg, script, where, depth) => {
		const line = packages.get(pkg)?.[script];
		if (line === undefined) {
			problems.push(`${where}: no script "${script}" in ${label(pkg)}`);
			return;
		}
		checkLine(line, pkg, `${where} -> ${pkg}#${script}`, depth + 1);
	};

	/**
	 * @param {string[]} words
	 * @param {string} pkg
	 * @param {string} where
	 * @param {number} depth
	 */
	const checkCommand = (words, pkg, where, depth) => {
		let i = 0;
		while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i++;
		const rest = words.slice(i);
		const [first] = rest;
		if (first === undefined) return;
		if (first === 'pnpm') {
			problems.push(
				`${where} runs pnpm (\`${rest.join(' ')}\`): use grun <script>, or the binary itself`,
			);
			return;
		}
		if (first === 'grun' || first === 'ghostrun') {
			let j = 1;
			let target = pkg;
			if (['-C', '--dir', '--filter'].includes(rest[j])) {
				target = resolve(pkg, rest[j + 1] ?? '.');
				j += 2;
			}
			if (rest[j] === undefined) return;
			runScript(target, rest[j], where, depth);
			return;
		}
		if (first === 'ldenv' || first === 'ldrun') {
			let j = 1;
			while (j < rest.length) {
				if (LDENV_VALUE_OPTIONS.has(rest[j])) j += 2;
				else if (
					rest[j].startsWith('-') ||
					/^[A-Za-z_][A-Za-z0-9_]*=/.test(rest[j])
				)
					j++;
				else break;
			}
			/** @type {string[][]} */
			const sequence = [[]];
			for (const word of rest.slice(j)) {
				if (word === '~~') sequence.push([]);
				else sequence[sequence.length - 1].push(word);
			}
			for (const part of sequence) checkCommand(part, pkg, where, depth);
			return;
		}
		if (first === 'as-soon') {
			let j = 1;
			while (j < rest.length && rest[j].startsWith('-'))
				j += rest[j] === '-w' ? 2 : 1;
			checkCommand(rest.slice(j), pkg, where, depth);
			return;
		}
		if (first === 'expand-vars') checkCommand(rest.slice(1), pkg, where, depth);
	};

	for (const file of files) {
		if (!file.endsWith('.kdl')) continue;
		const pkg = packageOf(
			posix.dirname(file) === '.' ? '' : posix.dirname(file),
		);
		for (const pane of panes(read(file))) {
			const where = `${file}:${pane.line}: pane "${pane.name}"`;
			if (pane.command === 'pnpm') {
				problems.push(
					`${where} runs pnpm (\`pnpm ${pane.args.join(' ')}\`): use grun`,
				);
			} else if (pane.command === 'bash' || pane.command === 'sh') {
				const at = pane.args.indexOf('-c');
				if (at >= 0 && pane.args[at + 1] !== undefined) {
					for (const words of commands(pane.args[at + 1])) {
						if (words[0] === 'pnpm') {
							problems.push(
								`${where} runs pnpm (\`${words.join(' ')}\`): use grun`,
							);
						} else checkCommand(words, pkg, where, 0);
					}
				}
			} else if (pane.command === 'ldrun' && pane.args[0] === 'pnpm') {
				problems.push(
					`${where} runs pnpm (\`ldrun ${pane.args.join(' ')}\`): use grun`,
				);
			} else {
				checkCommand([pane.command, ...pane.args], pkg, where, 0);
			}
		}
	}
	return problems;
}

/** @param {string} root */
function trackedFiles(root) {
	return execFileSync('git', ['ls-files', '-z'], {
		cwd: root,
		encoding: 'utf8',
	})
		.split('\0')
		.filter((file) => file !== '' && existsSync(join(root, file)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const root = process.cwd();
	const problems = checkDevPanes({
		files: trackedFiles(root),
		read: (file) => readFileSync(join(root, file), 'utf8'),
	});
	if (problems.length > 0) {
		for (const problem of problems) console.error(problem);
		process.exit(1);
	}
	console.log('every dev pane runs through grun, with no pnpm left alive');
}
