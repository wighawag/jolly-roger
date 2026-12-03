import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {checkDevPorts, parsePortsFile} from '../../scripts/check-dev-ports.mjs';

/**
 * `dev/ports.env` is the one source of the dev stack's port names and values
 * (`scripts/check-dev-ports.mjs` says why). This holds the script to its rules
 * on small fixtures, then runs it on this repository: a branch that adds a
 * service adds its port there, and every default kept outside ldenv stays equal
 * to it.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const PORTS =
	'PORT_RPC=8545\nPORT_NODE=8546\n# the faucet\nPORT_FAUCET=34010\n\nPORT_WEB=5173\n';

function check(files: Record<string, string>): string[] {
	return checkDevPorts({
		files: Object.keys(files),
		read: (file: string) => files[file],
	});
}

function scripts(entries: Record<string, string>): string {
	return JSON.stringify({scripts: entries});
}

describe('dev/ports.env format', () => {
	it('reads NAME=<integer> lines, comments and blank lines', () => {
		const {ports, problems} = parsePortsFile(PORTS);
		expect(problems).toEqual([]);
		expect([...ports.entries()]).toEqual([
			['PORT_RPC', 8545],
			['PORT_NODE', 8546],
			['PORT_FAUCET', 34010],
			['PORT_WEB', 5173],
		]);
	});

	it.each([
		['PORT_RPC="8545"', 'quotes'],
		['export PORT_RPC=8545', 'export'],
		['PORT_RPC=${OTHER}', 'a reference'],
		['PORT_RPC = 8545', 'spaces'],
		['PORT_RPC=8545 # rpc', 'an inline comment'],
		['PORT_RPC=http', 'not an integer'],
		['port_rpc=8545', 'a lower-case name'],
	])('refuses %s (%s)', (line) => {
		expect(parsePortsFile(`${line}\n`).problems).toHaveLength(1);
	});

	it('refuses a port out of range and a name declared twice', () => {
		expect(parsePortsFile('PORT_RPC=0\n').problems).toHaveLength(1);
		expect(parsePortsFile('PORT_RPC=65536\n').problems).toHaveLength(1);
		expect(
			parsePortsFile('PORT_RPC=8545\nPORT_RPC=8546\n').problems,
		).toHaveLength(1);
	});

	it('is required', () => {
		expect(check({'contracts/.env': 'A=1\n'})).toEqual([
			expect.stringContaining('dev/ports.env is missing'),
		]);
	});
});

describe('every port name is declared', () => {
	it('passes the template shape', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'contracts/.env':
					'LDENV_EXTRA_FILES=../dev/ports.env,../.localup/env\nETH_NODE_URI_localhost="http://127.0.0.1:${PORT_RPC}"\n',
				'web/.env.localhost':
					'PUBLIC_NODE_URL="//:${PORT_RPC}"\nPUBLIC_FAUCET_LINK="//:$PORT_FAUCET"\n',
				'contracts/package.json': scripts({
					'node:local':
						'ldenv -d localhost hardhat --network local node --port @@PORT_NODE',
					'node:purgatory':
						'ldenv purgatory --port @@PORT_RPC --rpc-url http://localhost:@@PORT_NODE',
					fuzd: 'ldenv fuzd --chain 31337=http://127.0.0.1:@@PORT_RPC#finality=1',
					export: 'ldenv rocketh-export -e @@MODE @@',
					index:
						'ldenv ei -n @@{ETH_NODE_URI_@@MODE,ETH_NODE_URI:-} -f indexed/@@MODE.json @@',
					wait: 'ldenv wait-on ../deployments/@@{MODE:-}/A.json @@',
				}),
			}),
		).toEqual([]);
	});

	it('finds an undeclared name in a .env file, a script, compose and code', () => {
		const problems = check({
			'dev/ports.env': PORTS,
			'web/.env': 'PUBLIC_X="//:${PORT_OTHER}"\n',
			'web/package.json': scripts({
				dev: 'ldenv serve --port @@SERVICE_PORT',
				serve: 'ldenv serve --port @@{OTHER_PORT}',
			}),
			'dev/docker-compose.yml': "ports:\n  - '${PORT_IPFS:-5001}:5001'\n",
			'web/notifier/serve.ts':
				'const port = Number(env.NOTIFIER_PUSH_PORT ?? 34005);\n',
		});
		expect(problems).toEqual([
			expect.stringContaining('web/.env: PORT_OTHER'),
			expect.stringContaining('web/package.json: SERVICE_PORT'),
			expect.stringContaining('web/package.json: OTHER_PORT'),
			expect.stringContaining('dev/docker-compose.yml: PORT_IPFS'),
			expect.stringContaining('web/notifier/serve.ts: NOTIFIER_PUSH_PORT'),
		]);
	});

	it('finds a shell default in a script, which is also not Windows-safe', () => {
		expect(
			check({
				'dev/ports.env': `${PORTS}PORT_WALLET_HOST=50000\n`,
				'web/package.json': scripts({
					'wallet-host': 'dev-wallet-host --port ${PORT_WALLET_HOST:-50000}',
				}),
			}),
		).toEqual([expect.stringContaining('inline default')]);
	});

	it('leaves E2E_* names, shell scripts, app code and tests alone', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'scripts/run-e2e-tests.sh':
					'NOTIFIER_PUSH_PORT="${E2E_NOTIFIER_PUSH_PORT:-34105}"\n',
				'web/playwright.config.ts':
					'const PORT = Number(env.E2E_PORT || 4173);\n',
				'web/e2e/fixtures/x.ts': 'env.SOME_PORT ?? 1;\n',
				'web/test/x.test.ts': 'env.SOME_PORT ?? 1;\n',
				'web/src/lib/x.ts': 'env.SOME_PORT ?? 1;\n',
			}),
		).toEqual([]);
	});
});

describe('defaults kept outside ldenv equal dev/ports.env', () => {
	it('holds a code default to the declared value', () => {
		const ports = `${PORTS}NOTIFIER_PUSH_PORT=34005\n`;
		expect(
			check({
				'dev/ports.env': ports,
				'web/notifier/serve.ts':
					"const a = Number(process.env.NOTIFIER_PUSH_PORT ?? '34005');\n",
			}),
		).toEqual([]);
		expect(
			check({
				'dev/ports.env': ports,
				'web/notifier/serve.ts':
					'const a = Number(env.NOTIFIER_PUSH_PORT || 34006);\n',
			}),
		).toEqual([
			expect.stringContaining('defaults to 34006, dev/ports.env says 34005'),
		]);
	});

	it('holds a compose default to the declared value', () => {
		const ports = `${PORTS}PORT_IPFS=5001\n`;
		expect(
			check({
				'dev/ports.env': ports,
				'dev/docker-compose.yml': "- '${PORT_IPFS:-5001}:5001'\n",
			}),
		).toEqual([]);
		expect(
			check({
				'dev/ports.env': ports,
				'dev/docker-compose.yml': "- '${PORT_IPFS:-5002}:5001'\n",
			}),
		).toEqual([expect.stringContaining('defaults to 5002')]);
	});
});

describe('no inline default where ldenv resolves the name', () => {
	it('flags ${X:-d} in a .env file and @@{X:-d} or @@{X-d} in a script', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'contracts/.env': 'URL="http://127.0.0.1:${PORT_RPC:-8545}"\n',
				'contracts/package.json': scripts({
					faucet: 'ldenv faucet --port @@{PORT_FAUCET:-34010}',
					node: 'ldenv hardhat node --port @@{PORT_NODE-8546}',
				}),
			}),
		).toEqual([
			expect.stringContaining(
				'contracts/.env: ${PORT_RPC:-8545} gives PORT_RPC an inline default',
			),
			expect.stringContaining(
				'contracts/package.json: @@{PORT_FAUCET:-34010} gives',
			),
			expect.stringContaining(
				'contracts/package.json: @@{PORT_NODE-8546} gives',
			),
		]);
	});

	it('flags a list whose names include a declared one, and checks each name', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'web/package.json': scripts({
					dev: 'ldenv vite --port @@{WEB_PORT,PORT_WEB}',
				}),
			}),
		).toEqual([expect.stringContaining('web/package.json: WEB_PORT')]);
	});

	it('checks the references nested in a template, its default included', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'web/package.json': scripts({
					a: 'ldenv x --url @@{URL:-http://localhost:@@OTHER_PORT}',
					b: 'ldenv x --port @@{SET_PORT:-@@{PORT_RPC:-8545}}',
				}),
			}),
		).toEqual([
			expect.stringContaining('web/package.json: OTHER_PORT'),
			expect.stringContaining('web/package.json: SET_PORT'),
			expect.stringContaining('web/package.json: @@{PORT_RPC:-8545} gives'),
		]);
	});

	it("flags ldenv 0.7's @: forms, which ldenv 0.8 reads as literal text", () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'contracts/package.json': scripts({
					faucet: 'ldenv faucet --port @@PORT_FAUCET@:34010@:',
					fuzd: 'ldenv fuzd --chain 31337=@@URL@:#finality=1',
				}),
			}),
		).toEqual([
			expect.stringContaining('contracts/package.json: @@PORT_FAUCET@: is'),
			expect.stringContaining('contracts/package.json: @@URL@: is'),
		]);
	});

	it('flags a .env file defining a declared name, which never applies', () => {
		expect(
			check({'dev/ports.env': PORTS, 'web/.env': 'PORT_WEB=3000\n'}),
		).toEqual([expect.stringContaining('web/.env: defines PORT_WEB')]);
	});
});

describe('this repository', () => {
	it('declares every port it uses in dev/ports.env', () => {
		const done = spawnSync('node', [`${ROOT}scripts/check-dev-ports.mjs`], {
			cwd: ROOT,
			encoding: 'utf8',
		});
		expect(done.stderr).toBe('');
		expect(done.status).toBe(0);
	});
});
