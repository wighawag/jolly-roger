import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

/**
 * A watcher in `contracts` hands its command the env the package's ldenv
 * resolves. as-soon loads the package's env files itself before it runs its
 * command, and the command inherits what it loaded as PROCESS environment,
 * which outranks the files the command's own ldenv reads. So as-soon must
 * resolve `ETH_NODE_URI_localhost="http://127.0.0.1:${PORT_RPC}"` (contracts/.env)
 * as ldenv does, through `LDENV_EXTRA_FILES` (dev/ports.env, then .localup/env).
 * Every as-soon before 0.2.0 bundled ldenv 0.3, which ignores LDENV_EXTRA_FILES:
 * the value became `http://127.0.0.1:`. It matters wherever no ldenv runs before
 * as-soon: the bare watchers (`compile:watch`, `typescript:watch`, `test:watch`)
 * and a `deploy:watch` that starts with as-soon, where every dev deploy then
 * posted to port 80 (stratagems, LD22). A `deploy:watch` written
 * `ldenv -m localhost as-soon ...` was safe, since the outer ldenv sets the
 * value first and as-soon keeps it.
 */
const CONTRACTS = fileURLToPath(new URL('../../contracts/', import.meta.url));
const MARK = 'SEEN_BY_THE_COMMAND=';
const PRINT = `console.log(${JSON.stringify(MARK)} + (process.env.ETH_NODE_URI_localhost ?? ''))`;

/** The environment of a terminal that has not loaded any env file yet. */
function cleanEnv(): NodeJS.ProcessEnv {
	const env = {...process.env};
	for (const key of Object.keys(env)) {
		if (/^(PORT_|LDENV_|ETH_NODE_URI|MODE$|FUZD_PORT$|STATE_DIR$)/.test(key))
			delete env[key];
	}
	return env;
}

/** Runs `bin args... node -e PRINT` in contracts/ and resolves with the value the command printed. */
function seen(bin: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn(
			CONTRACTS + 'node_modules/.bin/' + bin,
			[...args, process.execPath, '-e', PRINT],
			{cwd: CONTRACTS, env: cleanEnv()},
		);
		let out = '';
		let err = '';
		const timer = setTimeout(() => {
			child.kill();
			reject(new Error(`${bin}: no output in time\n${out}\n${err}`));
		}, 20000);
		const done = (value: string) => {
			clearTimeout(timer);
			child.kill();
			resolve(value);
		};
		child.stdout.on('data', (data) => {
			out += data;
			const match = new RegExp(`^${MARK}(.*)\\r?\\n`, 'm').exec(out);
			if (match) done(match[1]);
		});
		child.stderr.on('data', (data) => (err += data));
		child.on('exit', (code) => {
			if (!new RegExp(`^${MARK}`, 'm').test(out)) {
				clearTimeout(timer);
				reject(
					new Error(
						`${bin} exited ${code} before its command printed\n${out}\n${err}`,
					),
				);
			}
		});
	});
}

describe("the contracts' watchers", () => {
	it("gives its command the node's URL as the package's ldenv resolves it", async () => {
		const ldenv = await seen('ldenv', []);
		// not empty and not cut at the port (a .env.local may point it elsewhere)
		expect(ldenv).toMatch(/[^:]$/);
		// -w deploy: a small folder to watch
		expect(await seen('as-soon', ['-w', 'deploy'])).toBe(ldenv);
	}, 60000);
});
