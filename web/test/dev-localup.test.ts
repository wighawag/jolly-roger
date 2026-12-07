import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

/**
 * The dev stack's wiring for `localup` and its Ethereum preset
 * (`localup-ethereum`, see dev/README.md, "Ports, and several checkouts at
 * once"). localup runs the generation command of `dev/localup.json` with only
 * the ROOT's `node_modules/.bin` on PATH, so both tools are root
 * devDependencies; a cascade that takes a node's own root `package.json` must
 * keep them. The node goes through the preset's launcher (hardhat unless
 * `DEV_NODE=anvil`), and purgatory and the faucet keep their state under the
 * generation's `STATE_DIR` when localup gives one.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function read(file: string): string {
	return readFileSync(ROOT + file, 'utf8');
}

function json(file: string): any {
	return JSON.parse(read(file));
}

/** `dev/ports.env`'s `NAME=<port>` lines (templint checks the file's format). */
function portsEnv(text: string): Map<string, number> {
	const ports = new Map<string, number>();
	for (const [, name, port] of text.matchAll(
		/^([A-Z][A-Z0-9_]*)=([0-9]+)$/gm,
	)) {
		ports.set(name, Number(port));
	}
	return ports;
}

/** A `.env` line's raw value (quotes kept), or undefined. */
function envLine(text: string, name: string): string | undefined {
	const line = text.split('\n').find((l) => l.startsWith(`${name}=`));
	return line?.slice(name.length + 1);
}

const root = json('package.json');
const contracts = json('contracts/package.json');
const config = json('dev/localup.json');
const contractsEnv = read('contracts/.env');

describe('dev/localup.json', () => {
	it('names a generation command a root devDependency provides', () => {
		expect(config.generation.command).toEqual(['localup-ethereum', 'chain-id']);
		expect(root.devDependencies).toHaveProperty('localup-ethereum');
		expect(root.devDependencies).toHaveProperty('localup');
	});

	it('reuses a persistent generation only once anvil dumped its state', () => {
		expect(config.generation.reuseIfExists).toBe('anvil-state.json');
		expect(config.modes.persistent.env).toEqual({DEV_NODE: 'anvil'});
	});

	it('sets no name of dev/ports.env or of the core', () => {
		const ports = portsEnv(read('dev/ports.env'));
		expect(ports.has('PORT_RPC')).toBe(true);
		const taken = new Set([
			...ports.keys(),
			'DEV_SESSION',
			'STATE_DIR',
			'LOCALUP_MODE',
		]);
		for (const mode of Object.values<any>(config.modes ?? {})) {
			for (const name of Object.keys(mode.env ?? {})) {
				expect(taken.has(name), name).toBe(false);
				expect(name.startsWith('LDENV_'), name).toBe(false);
			}
		}
	});
});

describe('the node, purgatory and the faucet', () => {
	it('runs the node through the launcher, its port from PORT_NODE', () => {
		expect(contracts.scripts['node:local']).toContain(
			'localup-ethereum node --port @@PORT_NODE -- ',
		);
	});

	it("keeps purgatory's db under STATE_DIR, without --reset-db", () => {
		const script: string = contracts.scripts['node:purgatory'];
		expect(script).toContain('--db @@{STATE_DIR:-.}/purgatory.db');
		expect(script).not.toContain('--reset-db');
	});

	it("keeps the faucet's db under STATE_DIR, in memory without it", () => {
		expect(envLine(contractsEnv, 'DB')).toBe(
			'"${STATE_DIR:+$STATE_DIR/faucet.db}"',
		);
	});

	it('gives anvil its extra arguments, none the launcher refuses', () => {
		const value = envLine(contractsEnv, 'ANVIL_ARGS');
		expect(value).toBeDefined();
		const args = value!.split(/[\s"]+/).filter((arg) => arg.length > 0);
		for (const flag of [
			'--port',
			'--chain-id',
			'--state',
			'--load-state',
			'--dump-state',
		]) {
			expect(
				args.filter((arg) => arg === flag || arg.startsWith(`${flag}=`)),
				flag,
			).toEqual([]);
		}
		// -p, also attached (-p8545)
		expect(
			args.filter((arg) => arg.startsWith('-p') && !arg.startsWith('--')),
			'-p',
		).toEqual([]);
	});
});
