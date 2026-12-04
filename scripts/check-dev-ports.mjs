#!/usr/bin/env node
/**
 * Does `dev/ports.env` declare every port this repository uses, and does every
 * default kept outside ldenv still equal it?
 *
 * ## Why there is one file of ports
 *
 * `dev/ports.env` is the single source of the dev stack's port names and their
 * values (`PORT_RPC=8545`, one per line). Every package's `.env` loads it
 * through ldenv's `LDENV_EXTRA_FILES=../dev/ports.env,../.localup/env`, so a
 * `.env` value writes `${PORT_RPC}` and a script argument `@@PORT_RPC`, with NO
 * inline default: without `localup` the committed value applies (today's port),
 * with it `.localup/env` (the second file) overrides it per checkout, and a
 * missing `dev/ports.env` fails loudly (ldenv refuses an `@@X` with no value)
 * instead of running on a wrong port. `localup` reads the same file to know
 * which ports to allocate. A branch that adds a service adds one line.
 *
 * What does not go through ldenv keeps a default of its own: service code
 * reading `process.env.X ?? <port>` when run outside ldenv, a compose file's
 * `${X:-<port>}`. Those copies are the only duplication left, and this check
 * holds them equal to the file.
 *
 * ## What it reports
 *
 *   - `dev/ports.env` missing, or breaking its format rules (shared with
 *     localup's reader): only `NAME=<integer>` lines (1 to 65535), blank lines
 *     and `#` comments; no quotes, no `export`, no references, no spaces; a
 *     name once.
 *   - a port-like name (`PORT_*` or `*_PORT`) used and not declared there: in a
 *     tracked `.env*` file, a `package.json` script, a compose file, or service
 *     code (`process.env.X` / `env.X`);
 *   - a default that differs from the declared value: a code `?? <n>` / `|| <n>`
 *     or a compose `${X:-<n>}`;
 *   - an inline default on a declared name where ldenv resolves it (`${X:-d}`
 *     in a `.env*` file or a script, `@@{X:-d}` or `@@{X-d}` in a script),
 *     which would hide a missing `dev/ports.env`; and a `.env*` file DEFINING a
 *     declared name, which the extra files outrank, so the line would never
 *     apply;
 *   - an `@@X@:` left from ldenv 0.7 (its default and suffix forms): ldenv 0.8
 *     ends the name at the `@` and passes `@:...` on as literal text, so the
 *     argument would silently be wrong;
 *   - a FIXED port, one `localup` cannot move: `--port <n>` (or `--port=<n>`)
 *     and a URL port on a loopback or page-relative host (`localhost`,
 *     `127.0.0.1`, `0.0.0.0`, `[::1]`, `//:`), whatever the number, in a zellij
 *     pane's `args` or `command` (every tracked `.kdl` file), a `package.json`
 *     script, a compose file and the dev stack's `.env` files (`.env`,
 *     `.env.localhost`); in pane arguments and scripts also a bare number
 *     `dev/ports.env` declares;
 *   - a service-code default holding a port (`env.X ?? 'http://127.0.0.1:8545'`,
 *     `env.X || 8545`) for a name X that is not a port name, unless the `.env`
 *     or `.env.localhost` ldenv loads for that code sets X: its package's (the
 *     nearest folder up with a `package.json`), or the files of the folder that
 *     package names as `LDENV_BASE_FOLDER`. Without such a line the service
 *     runs on the fixed default whatever `localup` allocated. A bare number
 *     default counts only when `dev/ports.env` declares it, and a name is a
 *     port name only as `PORT_*` or `*_PORT`, so `env.PORT ?? 3000` passes.
 *
 * Not dev ports, so left alone: a URL on another host (`ethereum.local:8545` is
 * the LAN box's node, `ETH_NODE_URI_lan`), and the `.env.<mode>` files of
 * modes the dev stack does not run (`web/.env.lan`, `.env.sepolia`). A
 * deliberate fixed port carries a marker on its line or on a comment-only
 * line above, `dev-ports: fixed <reason>` in a comment, the reason required
 * (JSON has no comments, so a script cannot be marked: take its port from
 * `dev/ports.env`).
 *
 * The `@@` grammar is ldenv 0.10's (the repository is on ^0.10.0): `/` lists,
 * the conditional forms and the `@@~` and `@@...` markers; the forms 0.10
 * refuses (a `,` list, the 0.9 markers `@@?` and `@@*`) are flagged.
 *
 * Out of scope on purpose: `E2E_*` names (the e2e harness's own ports, set by
 * its script) and shell scripts (`scripts/run-e2e-tests.sh` gives the services
 * their e2e ports, which differ from the dev ones on purpose). Service code
 * means tracked `.ts`/`.js`/`.mjs`/`.cjs` files outside `web/src` (the app
 * reads its public variables through the kit), tests and e2e code.
 *
 * Run it from the repository root: `node scripts/check-dev-ports.mjs`. It exits
 * 1 with one line per problem. `web/test/dev-ports.test.ts` runs it on fixtures
 * and on this repository.
 */
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {basename, join, posix} from 'node:path';
import {fileURLToPath} from 'node:url';

export const PORTS_FILE = 'dev/ports.env';

const NAME = '[A-Z_][A-Z0-9_]*';
const PORT_NAME = /^(?:PORT_[A-Z0-9_]+|[A-Z0-9_]+_PORT)$/;

/**
 * Is `name` a port name this check governs?
 * @param {string} name
 */
export function isPortName(name) {
	return PORT_NAME.test(name) && !name.startsWith('E2E_');
}

/**
 * Parse `dev/ports.env`.
 * @param {string} content
 * @returns {{ports: Map<string, number>, problems: string[]}}
 */
export function parsePortsFile(content) {
	/** @type {Map<string, number>} */
	const ports = new Map();
	/** @type {string[]} */
	const problems = [];
	const lines = content.split(/\r?\n/);
	lines.forEach((line, index) => {
		const where = `${PORTS_FILE}:${index + 1}`;
		if (line === '' || line.startsWith('#')) return;
		const match = new RegExp(`^(${NAME})=([0-9]+)$`).exec(line);
		if (!match) {
			problems.push(
				`${where}: not a NAME=<integer> line (no quotes, export, references, spaces or inline comments): ${line}`,
			);
			return;
		}
		const [, name, value] = match;
		const port = Number(value);
		if (port < 1 || port > 65535) {
			problems.push(`${where}: ${name}=${value} is not a port (1 to 65535)`);
			return;
		}
		if (ports.has(name)) {
			problems.push(`${where}: ${name} is declared twice`);
			return;
		}
		ports.set(name, port);
	});
	return {ports, problems};
}

/**
 * A loopback or page-relative URL's port: `//:8545`, `localhost:5173`,
 * `127.0.0.1:8546`, `0.0.0.0:80`, `[::1]:7000`, and wait-on's `tcp:8545`.
 * Another host is not the dev stack (`ethereum.local:8545` is the LAN box).
 */
const LOOPBACK_URL_PORT =
	/(?:\/\/|\blocalhost|\b127\.0\.0\.1|\b0\.0\.0\.0|\[::1\]|\btcp):([0-9]{1,5})(?![0-9])/g;
const PORT_OPTION = /--port(?:=|["'\s]+)([0-9]+)(?![0-9])/g;
const BARE_NUMBER = /(?<![0-9A-Za-z_.:/-])([0-9]+)(?![0-9A-Za-z_.])/g;
const MARKER = /dev-ports:\s*fixed\b(.*)$/;

/**
 * The fixed ports written in `text`: `--port <n>`, a loopback URL's port, and,
 * when `bare` is given, a number standing alone that it holds.
 * @param {string} text
 * @param {Set<number>} [bare] the declared ports, flagged when they stand alone
 * @returns {string[]} each as written (`--port <n>` normalised), in order
 */
export function fixedPorts(text, bare) {
	/** @type {{at: number, end: number, text: string}[]} */
	const found = [];
	for (const match of text.matchAll(PORT_OPTION)) {
		found.push({
			at: match.index,
			end: match.index + match[0].length,
			text: `--port ${match[1]}`,
		});
	}
	for (const match of text.matchAll(LOOPBACK_URL_PORT)) {
		found.push({
			at: match.index,
			end: match.index + match[0].length,
			text: match[0],
		});
	}
	if (bare) {
		for (const match of text.matchAll(BARE_NUMBER)) {
			const at = match.index;
			if (!bare.has(Number(match[1]))) continue;
			if (found.some((f) => at >= f.at && at < f.end)) continue;
			found.push({at, end: at + match[0].length, text: match[0]});
		}
	}
	return found.sort((a, b) => a.at - b.at).map((f) => f.text);
}

/**
 * Is line `index` of `lines` marked `dev-ports: fixed <reason>`: on it, or on
 * the line above when that line is only a comment (so a marked line does not
 * also cover the next one)?
 * @param {string[]} lines
 * @param {number} index
 * @param {boolean} hashComments `#` starts a comment (a `.env` or compose
 *   file); in code and `.kdl` files it does not (`#field` is code)
 * @returns {'none' | 'marked' | 'no-reason'}
 */
function marker(lines, index, hashComments) {
	const above = lines[index - 1];
	const comment =
		above !== undefined &&
		(hashComments ? /^\s*(?:#|\/\/)/ : /^\s*(?:\/\/|\*|\/\*)/).test(above);
	for (const line of [lines[index], comment ? above : undefined]) {
		const match = line === undefined ? null : MARKER.exec(line);
		if (!match) continue;
		return /[A-Za-z0-9]/.test(match[1]) ? 'marked' : 'no-reason';
	}
	return 'none';
}

/** @param {string} file the dev stack's `.env` files: no mode, or `localhost` */
function isDevEnvFile(file) {
	return basename(file) === '.env' || basename(file) === '.env.localhost';
}

/** @param {string} file */
function isEnvFile(file) {
	return basename(file).startsWith('.env') && !file.endsWith('.local');
}

/** @param {string} file */
function isComposeFile(file) {
	return /(^|[-_.])compose[^/]*\.ya?ml$/.test(basename(file));
}

/** @param {string} file */
function isServiceCode(file) {
	if (!/\.(?:[cm]?js|ts)$/.test(file)) return false;
	if (file.startsWith('web/src/')) return false;
	if (/(^|\/)(test|tests|e2e|node_modules|dist)\//.test(file)) return false;
	if (/\.(test|spec)\.[cm]?[jt]s$/.test(file)) return false;
	if (file === 'scripts/check-dev-ports.mjs') return false;
	return true;
}

/**
 * Check a repository.
 * @param {{files: string[], read: (file: string) => string}} repo the tracked
 *   files (paths relative to the root, `/`-separated) and a reader for them
 * @returns {string[]} the problems, one line each; empty when it holds
 */
export function checkDevPorts({files, read}) {
	if (!files.includes(PORTS_FILE)) {
		return [
			`${PORTS_FILE} is missing: it declares the dev stack's port names and values`,
		];
	}
	const {ports, problems} = parsePortsFile(read(PORTS_FILE));

	/** @type {(file: string, name: string, how: string) => boolean} */
	const undeclared = (file, name, how) => {
		if (isPortName(name) && !ports.has(name)) {
			problems.push(
				`${file}: ${name} (${how}) is not declared in ${PORTS_FILE}`,
			);
			return true;
		}
		return false;
	};
	/** @type {(file: string, name: string, value: string, how: string) => void} */
	const differs = (file, name, value, how) => {
		const declared = ports.get(name);
		if (declared !== undefined && Number(value) !== declared) {
			problems.push(
				`${file}: ${how} ${name} defaults to ${value}, ${PORTS_FILE} says ${declared}`,
			);
		}
	};
	/** @type {(file: string, name: string, text: string) => void} */
	const inlineDefault = (file, name, text) => {
		if (ports.has(name)) {
			problems.push(
				`${file}: ${text} gives ${name} an inline default; write it without one, ${PORTS_FILE} provides it`,
			);
		}
	};

	/** @type {(file: string, lines: string[], index: number, found: string[]) => void} */
	const fixed = (file, lines, index, found) => {
		if (found.length === 0) return;
		const where = `${file}:${index + 1}`;
		const marked = marker(lines, index, isEnvFile(file) || isComposeFile(file));
		if (marked === 'marked') return;
		if (marked === 'no-reason') {
			problems.push(
				`${where}: ${found.join(', ')} is marked dev-ports: fixed without a reason; a marker needs its reason (dev-ports: fixed, <why>)`,
			);
			return;
		}
		for (const port of found) {
			problems.push(
				`${where}: ${port} is a fixed port localup cannot move; take it from ${PORTS_FILE} (a name, @@NAME or \${NAME}), or mark the line "dev-ports: fixed <reason>" if it is meant`,
			);
		}
	};
	const declared = new Set(ports.values());
	const fileSet = new Set(files);

	/**
	 * Does the `.env` or `.env.localhost` ldenv loads for `file` (its package's,
	 * or its package's `LDENV_BASE_FOLDER`'s) set `name`?
	 * @type {(file: string, name: string) => boolean}
	 */
	const setForService = (file, name) => {
		let dir = posix.dirname(file);
		while (dir !== '.' && !fileSet.has(`${dir}/package.json`))
			dir = posix.dirname(dir);
		const folders = [dir];
		const envFiles = (/** @type {string} */ folder) =>
			['.env', '.env.localhost']
				.map((env) => posix.join(folder, env))
				.filter((env) => fileSet.has(env));
		for (const env of envFiles(dir)) {
			const base = /^\s*LDENV_BASE_FOLDER\s*=\s*["']?([^"'\s#]+)/m.exec(
				read(env),
			);
			if (base) folders.push(posix.join(dir, base[1]));
		}
		const defines = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`, 'm');
		return folders.some((folder) =>
			envFiles(folder).some((env) => defines.test(read(env))),
		);
	};

	// `${X}`, `${X:-d}`, `${X-d}`, `$X`, in a .env value or a script.
	/** @type {(file: string, text: string, options: {defaultsAllowed: boolean}) => void} */
	const references = (file, text, {defaultsAllowed}) => {
		const braced = new RegExp(`\\$\\{(${NAME})(?:(:?[-=+?])([^}]*))?\\}`, 'g');
		for (const match of text.matchAll(braced)) {
			const [whole, name, operator, value] = match;
			if (undeclared(file, name, whole)) continue;
			if (
				operator &&
				(operator === '-' ||
					operator === ':-' ||
					operator === '=' ||
					operator === ':=')
			) {
				if (defaultsAllowed)
					differs(file, name, value, 'the compose default of');
				else inlineDefault(file, name, whole);
			}
		}
		const bare = new RegExp(`\\$(${NAME})`, 'g');
		for (const [whole, name] of text.matchAll(bare))
			undeclared(file, name, whole);
	};

	for (const file of files) {
		if (file === PORTS_FILE) continue;
		if (file.endsWith('.kdl')) {
			const lines = read(file).split(/\r?\n/);
			lines.forEach((line, index) => {
				if (line.trim().startsWith('//')) return;
				if (!/\b(?:args|command)\b/.test(line)) return;
				const text = line.replace(/\bname="[^"]*"/g, '');
				fixed(file, lines, index, fixedPorts(text, declared));
			});
		}
		if (isEnvFile(file)) {
			const content = read(file);
			const lines = content.split(/\r?\n/);
			for (const [index, line] of lines.entries()) {
				if (line.trim().startsWith('#')) continue;
				if (isDevEnvFile(file)) fixed(file, lines, index, fixedPorts(line));
				const definition = new RegExp(
					`^\\s*(?:export\\s+)?(${NAME})\\s*=`,
				).exec(line);
				if (definition && ports.has(definition[1])) {
					problems.push(
						`${file}: defines ${definition[1]}, which ${PORTS_FILE} outranks (LDENV_EXTRA_FILES), so this line never applies; set it in .env.local or in ${PORTS_FILE}`,
					);
				} else if (definition) {
					undeclared(file, definition[1], 'defined here');
				}
				references(file, line, {defaultsAllowed: false});
			}
		} else if (basename(file) === 'package.json') {
			/** @type {Record<string, unknown>} */
			let scripts;
			try {
				scripts = JSON.parse(read(file)).scripts ?? {};
			} catch {
				continue;
			}
			for (const [scriptName, script] of Object.entries(scripts)) {
				if (typeof script !== 'string') continue;
				for (const port of fixedPorts(script, declared)) {
					problems.push(
						`${file}: script ${scriptName}: ${port} is a fixed port localup cannot move; take it from ${PORTS_FILE} (@@NAME)`,
					);
				}
				references(file, script, {defaultsAllowed: false});
				for (const reference of atReferences(script)) {
					if (reference.legacy) {
						problems.push(
							`${file}: ${reference.text}@: is an ldenv 0.7 form, which ldenv 0.8 passes on as literal text; write @@{NAME:-default} for a default, @@NAME then the text for a suffix`,
						);
					}
					if (reference.commaList) {
						problems.push(
							`${file}: ${reference.text} has a \`,\` in a list, which ldenv 0.10 refuses; separate the names or values with /`,
						);
					}
					if (reference.oldMarker) {
						problems.push(
							`${file}: ${reference.text} is an ldenv 0.9 marker, which ldenv 0.10 refuses; write @@~ for @@? and @@... for @@*`,
						);
					}
					for (const name of reference.names) {
						if (name.includes('@@')) continue; // a built name (`X_@@MODE`)
						if (undeclared(file, name, `@@${name}`)) continue;
						if (reference.hasDefault) inlineDefault(file, name, reference.text);
					}
				}
			}
		} else if (isComposeFile(file)) {
			const content = read(file);
			const lines = content.split(/\r?\n/);
			lines.forEach((line, index) => {
				if (line.trim().startsWith('#')) return;
				fixed(file, lines, index, fixedPorts(line));
			});
			references(file, content, {defaultsAllowed: true});
		} else if (isServiceCode(file)) {
			const content = read(file);
			const lines = content.split(/\r?\n/);
			const reads = new RegExp(
				`(?<![\\w$])(?:process\\.)?env(?:\\.(${NAME})|\\[['"](${NAME})['"]\\])(?:\\s*(?:\\?\\?|\\|\\|)\\s*(?:(['"\`])([^'"\`\\n]*)\\3|([0-9]+)\\b))?`,
				'g',
			);
			for (const match of content.matchAll(reads)) {
				const name = match[1] ?? match[2];
				const fallback = match[5] ?? match[4];
				if (isPortName(name)) {
					if (undeclared(file, name, `env.${name}`)) continue;
					if (fallback !== undefined && /^[0-9]+$/.test(fallback))
						differs(file, name, fallback, 'the code default of');
					continue;
				}
				if (fallback === undefined || name.startsWith('E2E_')) continue;
				if (fixedPorts(fallback, declared).length === 0) continue;
				if (setForService(file, name)) continue;
				const index = content.slice(0, match.index).split('\n').length - 1;
				if (/^\s*(?:\/\/|\*|\/\*)/.test(lines[index])) continue; // a comment
				const marked = marker(lines, index, false);
				if (marked === 'marked') continue;
				if (marked === 'no-reason') {
					problems.push(
						`${file}:${index + 1}: env.${name} falls back to ${fallback}, marked dev-ports: fixed without a reason; a marker needs its reason (dev-ports: fixed, <why>)`,
					);
					continue;
				}
				problems.push(
					`${file}:${index + 1}: env.${name} falls back to ${fallback}, a fixed port localup cannot move, and no .env or .env.localhost ldenv loads for it sets ${name}; set it there from ${PORTS_FILE} (\${PORT_...})`,
				);
			}
		}
	}
	return problems;
}

/**
 * The `@@` references of a script, as ldenv 0.10 reads them: `@@NAME` (the
 * name ends at the first character that cannot be in one), and `@@{...}`, a
 * list of names separated by `/` (each possibly built from nested references)
 * then an optional operator: `:-default` or `-default` (a default), `:+text`
 * or `+text` (a text when set), `==a/b:+text` or `!=a:+text` (a text on a
 * value). Either may carry a marker, `@@~` (dropped when empty) or `@@...`
 * (split into words). The lone `@@` slot is not a reference. Also reported:
 * the forms ldenv 0.10 refuses, a `,` in a name list (`commaList`) and the
 * 0.9 markers `@@?` and `@@*` (`oldMarker`).
 * @param {string} script
 * @returns {{text: string, names: string[], hasDefault: boolean, legacy: boolean, commaList: boolean, oldMarker: boolean}[]}
 */
export function atReferences(script) {
	/** @type {{text: string, names: string[], hasDefault: boolean, legacy: boolean, commaList: boolean, oldMarker: boolean}[]} */
	const references = [];
	let index = 0;
	while ((index = script.indexOf('@@', index)) !== -1) {
		const start = index;
		let at = index + 2;
		let oldMarker = false;
		if (script.startsWith('...', at)) at += 3;
		else if (script[at] === '~') at += 1;
		else if (script[at] === '?' || script[at] === '*') {
			at += 1;
			oldMarker = true;
		}
		if (script[at] === '{') {
			// the matching `}`, nested `@@{` counted
			let depth = 1;
			let end = at + 1;
			while (end < script.length && depth > 0) {
				if (
					script.startsWith('@@', end) &&
					/^@@(~|\.\.\.|\?|\*)?\{/.test(script.slice(end))
				) {
					depth++;
					end = script.indexOf('{', end) + 1;
				} else {
					if (script[end] === '}') depth--;
					end++;
				}
			}
			const body = script.slice(at + 1, end - 1);
			// the name list runs to the first top-level operator: `:-`, `-`,
			// `:+`, `+`, `==` or `!=`
			let cut = body.length;
			let hasDefault = false;
			let comparison = false;
			for (let i = 0, nested = 0; i < body.length; i++) {
				if (
					body.startsWith('@@', i) &&
					/^@@(~|\.\.\.|\?|\*)?\{/.test(body.slice(i))
				)
					nested++;
				else if (body[i] === '}' && nested > 0) nested--;
				else if (nested > 0) continue;
				else if (body[i] === '-' || body[i] === '+') {
					cut = body[i - 1] === ':' ? i - 1 : i;
					hasDefault = body[i] === '-';
					break;
				} else if (body.startsWith('==', i) || body.startsWith('!=', i)) {
					cut = i;
					comparison = true;
					break;
				}
			}
			const list = body.slice(0, cut);
			// the top-level parts of a list, split on `/` (and on `,`, which ldenv
			// 0.10 refuses), a nested `@@{...}` kept whole
			/** @param {string} text */
			const topLevel = (text) => {
				/** @type {string[]} */
				const parts = [];
				let comma = false;
				let part = '';
				for (let i = 0, nested = 0; i < text.length; i++) {
					if (/^@@(~|\.\.\.|\?|\*)?\{/.test(text.slice(i, i + 6))) nested++;
					else if (text[i] === '}' && nested > 0) nested--;
					else if (nested === 0 && (text[i] === '/' || text[i] === ',')) {
						if (text[i] === ',') comma = true;
						parts.push(part);
						part = '';
						continue;
					}
					part += text[i];
				}
				parts.push(part);
				return {parts, comma};
			};
			const {parts, comma: commaInNames} = topLevel(list);
			// a comparison's values run to its `:+` or `+`
			let commaList = commaInNames;
			if (comparison) {
				const rest = body.slice(cut + 2);
				const text = rest.search(/:?\+/);
				if (topLevel(text === -1 ? rest : rest.slice(0, text)).comma)
					commaList = true;
			}
			const names = parts
				.map((name) => name.trim())
				.filter((name) => name !== '');
			references.push({
				text: script.slice(start, end),
				names,
				hasDefault,
				legacy: false,
				commaList,
				oldMarker,
			});
			// on into the template: a reference nested in it (a built name's part,
			// a default, a text) is a reference of its own
			index = at + 1;
			continue;
		}
		const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(script.slice(at));
		if (!match) {
			if (oldMarker) {
				references.push({
					text: script.slice(start, at),
					names: [],
					hasDefault: false,
					legacy: false,
					commaList: false,
					oldMarker,
				});
			}
			index = at; // the slot, or not a reference
			continue;
		}
		const end = at + match[0].length;
		references.push({
			text: script.slice(start, end),
			names: [match[0]],
			hasDefault: false,
			legacy: script.startsWith('@:', end),
			commaList: false,
			oldMarker,
		});
		index = end;
	}
	return references;
}

/** @param {string} root */
function trackedFiles(root) {
	return execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'})
		.split('\0')
		.filter((file) => file !== '' && existsSync(join(root, file)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const root = process.cwd();
	const problems = checkDevPorts({
		files: trackedFiles(root),
		read: (file) => readFileSync(join(root, file), 'utf8'),
	});
	if (problems.length > 0) {
		for (const problem of problems) console.error(problem);
		process.exit(1);
	}
	console.log(`${PORTS_FILE}: every port name declared, every default equal`);
}
