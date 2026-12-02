import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {
	commandFor,
	parseArgs,
	readEnvValue,
	sessionName,
} from '../../dev/session.mjs';

/**
 * `dev/session.mjs` names, attaches to, creates and stops the dev stack's
 * zellij session (the root scripts `zellij` and `stop`). Its name decides
 * which stack `pnpm stop` reaches, and `localup` gives each checkout its own,
 * so the naming rule is pinned here, with the commands it runs.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const LOCALUP_ENV =
	'PORT_RPC=21000\nDEV_SESSION=jolly-roger-main-7068\nSTATE_DIR=/x/.localup/state/a\n';

describe('the session name', () => {
	it('is the package name without localup', () => {
		expect(sessionName({env: {}, packageName: 'jolly-roger'})).toBe(
			'jolly-roger',
		);
	});

	it('is .localup/env DEV_SESSION when localup wrote one', () => {
		expect(
			sessionName({
				env: {},
				localupEnv: LOCALUP_ENV,
				packageName: 'jolly-roger',
			}),
		).toBe('jolly-roger-main-7068');
	});

	it('falls back to the package name when .localup/env has none', () => {
		expect(
			sessionName({
				env: {},
				localupEnv: 'PORT_RPC=1\n',
				packageName: 'jolly-roger',
			}),
		).toBe('jolly-roger');
	});

	it('is the process value first, as everywhere else (localup warns about a stray one)', () => {
		expect(
			sessionName({
				env: {DEV_SESSION: 'mine'},
				localupEnv: LOCALUP_ENV,
				packageName: 'jolly-roger',
			}),
		).toBe('mine');
	});

	it('passes over an empty process value, which names nothing', () => {
		expect(
			sessionName({
				env: {DEV_SESSION: ''},
				localupEnv: LOCALUP_ENV,
				packageName: 'jolly-roger',
			}),
		).toBe('jolly-roger-main-7068');
	});

	it('names the attach and remote-chain sessions <session>-<suffix>-<MODE>', () => {
		expect(
			sessionName({
				env: {MODE: 'sepolia'},
				packageName: 'jolly-roger',
				suffix: 'attach',
			}),
		).toBe('jolly-roger-attach-sepolia');
		expect(
			sessionName({
				env: {MODE: 'sepolia'},
				localupEnv: LOCALUP_ENV,
				packageName: 'jolly-roger',
				suffix: 'remote-chain',
			}),
		).toBe('jolly-roger-main-7068-remote-chain-sepolia');
		expect(() =>
			sessionName({env: {}, packageName: 'jolly-roger', suffix: 'attach'}),
		).toThrow(/MODE is not set/);
	});

	it('reads one dotenv value, the last one winning', () => {
		expect(readEnvValue('A=1\nB="two"\nA=3\n', 'A')).toBe('3');
		expect(readEnvValue('A=1\nB="two"\n', 'B')).toBe('two');
		expect(readEnvValue('A=1\n', 'C')).toBeUndefined();
	});
});

describe('the command line', () => {
	it('takes attach, new <layout> and stop, each with an optional --suffix', () => {
		expect(parseArgs(['attach'])).toEqual({verb: 'attach', suffix: undefined});
		expect(parseArgs(['new', 'dev/zellij.kdl'])).toEqual({
			verb: 'new',
			layout: 'dev/zellij.kdl',
			suffix: undefined,
		});
		expect(parseArgs(['attach', '--suffix', 'attach'])).toEqual({
			verb: 'attach',
			suffix: 'attach',
		});
		expect(parseArgs(['stop'])).toEqual({verb: 'stop', suffix: undefined});
		expect(() => parseArgs(['new'])).toThrow(/usage/);
		expect(() => parseArgs(['start'])).toThrow(/usage/);
		expect(() => parseArgs(['attach', '--suffix'])).toThrow(/needs a name/);
	});

	it('runs zellij and zellij-launcher with argument arrays, no shell', () => {
		const bins = {
			node: '/usr/bin/node',
			zellijLauncher: '/x/zellij-launcher/dist/index.js',
		};
		expect(commandFor({verb: 'attach'}, 's', bins)).toEqual({
			command: '/usr/bin/node',
			args: ['/x/zellij-launcher/dist/index.js', 'a', 's'],
		});
		expect(
			commandFor({verb: 'new', layout: 'dev/zellij.kdl'}, 's', bins),
		).toEqual({
			command: 'zellij',
			args: ['-n', 'dev/zellij.kdl', '-s', 's'],
		});
		expect(commandFor({verb: 'stop'}, 's', bins)).toEqual({
			command: 'zellij',
			args: ['kill-session', 's'],
		});
	});

	it('refuses a wrong command line with a usage line', () => {
		const done = spawnSync('node', [`${ROOT}dev/session.mjs`, 'start'], {
			encoding: 'utf8',
		});
		expect(done.status).toBe(2);
		expect(done.stderr).toMatch(/usage/);
	});
});
