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
 *     argument would silently be wrong.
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
import {basename, join} from 'node:path';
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
		if (isEnvFile(file)) {
			const content = read(file);
			for (const line of content.split(/\r?\n/)) {
				if (line.trim().startsWith('#')) continue;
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
			for (const script of Object.values(scripts)) {
				if (typeof script !== 'string') continue;
				references(file, script, {defaultsAllowed: false});
				for (const reference of atReferences(script)) {
					if (reference.legacy) {
						problems.push(
							`${file}: ${reference.text}@: is an ldenv 0.7 form, which ldenv 0.8 passes on as literal text; write @@{NAME:-default} for a default, @@NAME then the text for a suffix`,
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
			references(file, read(file), {defaultsAllowed: true});
		} else if (isServiceCode(file)) {
			const content = read(file);
			const reads = new RegExp(
				`(?:process\\.)?env(?:\\.(${NAME})|\\[['"](${NAME})['"]\\])(\\s*(?:\\?\\?|\\|\\|)\\s*['"]?([0-9]+)\\b)?`,
				'g',
			);
			for (const match of content.matchAll(reads)) {
				const name = match[1] ?? match[2];
				if (undeclared(file, name, `env.${name}`)) continue;
				if (match[3]) differs(file, name, match[4], 'the code default of');
			}
		}
	}
	return problems;
}

/**
 * The `@@` references of a script, as ldenv 0.8 reads them: `@@NAME` (the name
 * ends at the first character that cannot be in one), and `@@{...}`, a list of
 * names (each possibly built from nested references) then an optional
 * `:-default` or `-default`. The lone `@@` slot is not a reference.
 * @param {string} script
 * @returns {{text: string, names: string[], hasDefault: boolean, legacy: boolean}[]}
 */
export function atReferences(script) {
	/** @type {{text: string, names: string[], hasDefault: boolean, legacy: boolean}[]} */
	const references = [];
	let index = 0;
	while ((index = script.indexOf('@@', index)) !== -1) {
		const start = index;
		if (script[index + 2] === '{') {
			// the matching `}`, nested `@@{` counted
			let depth = 1;
			let end = index + 3;
			while (end < script.length && depth > 0) {
				if (script.startsWith('@@{', end)) {
					depth++;
					end += 3;
				} else {
					if (script[end] === '}') depth--;
					end++;
				}
			}
			const body = script.slice(index + 3, end - 1);
			// the name list runs to the first top-level `:-` or `-`
			let cut = body.length;
			let hasDefault = false;
			for (let i = 0, nested = 0; i < body.length; i++) {
				if (body.startsWith('@@{', i)) nested++;
				else if (body[i] === '}' && nested > 0) nested--;
				else if (nested === 0 && body[i] === '-') {
					cut = body[i - 1] === ':' ? i - 1 : i;
					hasDefault = true;
					break;
				}
			}
			const names = body
				.slice(0, cut)
				.split(',')
				.map((name) => name.trim())
				.filter((name) => name !== '');
			references.push({
				text: script.slice(start, end),
				names,
				hasDefault,
				legacy: false,
			});
			// on into the template: a reference nested in it (a built name's part,
			// a default) is a reference of its own
			index = start + 3;
			continue;
		}
		const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(script.slice(index + 2));
		if (!match) {
			index += 2; // the slot, or not a reference
			continue;
		}
		const end = index + 2 + match[0].length;
		references.push({
			text: script.slice(start, end),
			names: [match[0]],
			hasDefault: false,
			legacy: script.startsWith('@:', end),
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
