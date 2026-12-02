#!/usr/bin/env node
/**
 * The dev stack's zellij session: attach to it, create it, stop it.
 *
 *   node dev/session.mjs attach [--suffix <name>]
 *   node dev/session.mjs new <layout.kdl> [--suffix <name>]
 *   node dev/session.mjs stop [--suffix <name>]
 *
 * The root scripts call it (`zellij`: `attach || new dev/zellij.kdl`, `stop`),
 * so `pnpm start` and `pnpm stop` typed in any terminal of a checkout reach the
 * same session.
 *
 * ## The session's name
 *
 * `DEV_SESSION` when the process environment sets it (not empty), else from
 * `.localup/env` (written by `localup start`, one session per checkout, so two
 * checkouts of this project run side by side), else the root package's name
 * (today's name, with no localup). `--suffix <name>` names a session of its own
 * beside it, `<session>-<name>-<MODE>`, MODE taken from the environment as the
 * root `attach` and `remote-chain` scripts' ldenv sets it.
 *
 * ## Why a script, and why it reads one value only
 *
 * The root must not load `.localup/env` through ldenv: ldenv exports what it
 * loads, so zellij and every pane would inherit the allocated ports as PROCESS
 * environment, which outranks each package's `.env.local` in the panes but not
 * in a terminal opened later. Each pane loads the file itself, through its own
 * package's ldenv. So this reads `DEV_SESSION` and nothing else, and exports
 * nothing. It runs everything without a shell (Windows-safe): zellij by name,
 * `zellij-launcher` as this Node with its bin file.
 */
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The value of `key` in a dotenv text (the `.localup/env` localup writes:
 * `KEY=VALUE` lines, no references), or undefined.
 * @param {string} text
 * @param {string} key
 */
export function readEnvValue(text, key) {
	/** @type {string | undefined} */
	let found;
	for (const line of text.split(/\r?\n/)) {
		const match =
			/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
		if (!match || match[1] !== key) continue;
		const value = match[2];
		const quoted = /^(['"])(.*)\1$/.exec(value);
		found = quoted ? quoted[2] : value;
	}
	return found;
}

/**
 * The session's name.
 * @param {{env: Record<string, string | undefined>, localupEnv?: string, packageName: string, suffix?: string}} input
 *   `localupEnv` is the content of `.localup/env` when it exists
 */
export function sessionName({env, localupEnv, packageName, suffix}) {
	// An empty value names nothing, so it is passed over like an unset one.
	let base = env.DEV_SESSION || undefined;
	if (base === undefined && localupEnv !== undefined) {
		base = readEnvValue(localupEnv, 'DEV_SESSION');
	}
	if (!base) base = packageName;
	if (suffix === undefined) return base;
	const mode = env.MODE;
	if (!mode) {
		throw new Error(
			`--suffix ${suffix} names <session>-${suffix}-<MODE>, and MODE is not set`,
		);
	}
	return `${base}-${suffix}-${mode}`;
}

/**
 * Parse the command line.
 * @param {string[]} argv the arguments after the script
 * @returns {{verb: 'attach' | 'new' | 'stop', layout?: string, suffix?: string}}
 */
export function parseArgs(argv) {
	const args = [...argv];
	let suffix;
	const at = args.indexOf('--suffix');
	if (at >= 0) {
		suffix = args[at + 1];
		if (!suffix) throw new Error('--suffix needs a name');
		args.splice(at, 2);
	}
	const [verb, layout, ...rest] = args;
	if (verb === 'new') {
		if (!layout || rest.length > 0)
			throw new Error('usage: session.mjs new <layout.kdl> [--suffix <name>]');
		return {verb, layout, suffix};
	}
	if ((verb === 'attach' || verb === 'stop') && layout === undefined) {
		return {verb, suffix};
	}
	throw new Error(
		'usage: session.mjs attach|new <layout.kdl>|stop [--suffix <name>]',
	);
}

/**
 * What to run, as an argument array (no shell).
 * @param {{verb: string, layout?: string}} args
 * @param {string} session
 * @param {{node: string, zellijLauncher: string}} bins
 * @returns {{command: string, args: string[]}}
 */
export function commandFor({verb, layout}, session, bins) {
	switch (verb) {
		case 'attach':
			// zellij-launcher deletes an EXITED session of that name first, then
			// attaches; it fails when there is none, which is the `||` of the
			// root script.
			return {command: bins.node, args: [bins.zellijLauncher, 'a', session]};
		case 'new':
			if (!layout) throw new Error('new needs a layout');
			return {command: 'zellij', args: ['-n', layout, '-s', session]};
		case 'stop':
			return {command: 'zellij', args: ['kill-session', session]};
		default:
			throw new Error(`unknown verb ${verb}`);
	}
}

function zellijLauncherBin() {
	const require = createRequire(join(ROOT, 'package.json'));
	const manifestPath = require.resolve('zellij-launcher/package.json');
	const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
	const bin =
		typeof manifest.bin === 'string'
			? manifest.bin
			: manifest.bin['zellij-launcher'];
	return join(dirname(manifestPath), bin);
}

function main() {
	let args;
	try {
		args = parseArgs(process.argv.slice(2));
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exit(2);
	}
	const localupFile = join(ROOT, '.localup', 'env');
	const packageName = JSON.parse(
		readFileSync(join(ROOT, 'package.json'), 'utf8'),
	).name;
	let session;
	try {
		session = sessionName({
			env: process.env,
			localupEnv: existsSync(localupFile)
				? readFileSync(localupFile, 'utf8')
				: undefined,
			packageName,
			suffix: args.suffix,
		});
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exit(2);
	}
	const {command, args: commandArgs} = commandFor(args, session, {
		node: process.execPath,
		zellijLauncher: args.verb === 'attach' ? zellijLauncherBin() : '',
	});
	const done = spawnSync(command, commandArgs, {stdio: 'inherit', cwd: ROOT});
	if (done.error) {
		console.error(`${command}: ${done.error.message}`);
		process.exit(1);
	}
	process.exit(done.status ?? 1);
}

if (
	process.argv[1] &&
	resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	main();
}
