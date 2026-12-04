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
						'ldenv ei -n @@{ETH_NODE_URI_@@MODE/ETH_NODE_URI:-} -f indexed/@@MODE.json @@',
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
					dev: 'ldenv vite --port @@{WEB_PORT/PORT_WEB}',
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

	it("flags ldenv 0.9's forms, which ldenv 0.10 refuses: a `,` list, @@? and @@*", () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'web/package.json': scripts({
					a: 'ldenv x --port @@{PORT_WEB,PORT_RPC}',
					b: 'ldenv x @@?PORT_WEB @@*PORT_RPC',
				}),
			}),
		).toEqual([
			expect.stringContaining(
				'web/package.json: @@{PORT_WEB,PORT_RPC} has a `,`',
			),
			expect.stringContaining('web/package.json: @@?PORT_WEB is'),
			expect.stringContaining('web/package.json: @@*PORT_RPC is'),
		]);
	});

	it('flags a `,` in a comparison and a bare @@? or @@*, and splits only the top-level list', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'web/package.json': scripts({
					a: 'ldenv x @@{MODE==a,b:+--slow} @@{MODE!=a/b:+--fast}',
					b: 'ldenv x @@* @@? y',
					c: 'ldenv x @@{X_@@{MODE/PORT_RPC}:-d}',
				}),
			}),
		).toEqual([
			expect.stringContaining(
				'web/package.json: @@{MODE==a,b:+--slow} has a `,`',
			),
			expect.stringContaining('web/package.json: @@* is'),
			expect.stringContaining('web/package.json: @@? is'),
		]);
	});

	it("reads ldenv 0.10's conditional forms and markers: their names, not a default", () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'web/package.json': scripts({
					a: 'ldenv x @@{PORT_WEB:+--port=@@PORT_WEB} @@{MODE==localhost/memory:+--slow}',
					b: 'ldenv x @@~{PORT_RPC!=none:+--rpc} @@~SOME_PORT @@...{PORT_NODE/OTHER_PORT}',
					c: 'ldenv x @@{PORT_FAUCET+--faucet}',
				}),
			}),
		).toEqual([
			expect.stringContaining('web/package.json: SOME_PORT'),
			expect.stringContaining('web/package.json: OTHER_PORT'),
		]);
	});

	it('flags a .env file defining a declared name, which never applies', () => {
		expect(
			check({'dev/ports.env': PORTS, 'web/.env': 'PORT_WEB=3000\n'}),
		).toEqual([expect.stringContaining('web/.env: defines PORT_WEB')]);
	});
});

describe('no fixed dev port that localup cannot move', () => {
	it('flags a port in a zellij pane, any .kdl file, args and command', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'dev/zellij.kdl': [
					'layout {',
					'\tpane name="node 8546" command="pnpm" {',
					'\t\targs "node:local" "--port" "8546"',
					'\t}',
					'\tpane command="pnpm" {',
					'\t\targs "x" "--url" "http://localhost:9000"',
					'\t}',
					'\t// args "--port" "1234"',
					'}',
				].join('\n'),
				'contracts/zellij.kdl':
					'pane command="faucet" {\n\targs "--port=4000" "34010"\n}\n',
			}),
		).toEqual([
			expect.stringContaining('dev/zellij.kdl:3: --port 8546'),
			expect.stringContaining('dev/zellij.kdl:6: localhost:9000'),
			expect.stringContaining('contracts/zellij.kdl:2: --port 4000'),
			expect.stringContaining('contracts/zellij.kdl:2: 34010'),
		]);
	});

	it('flags a port in a package.json script', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'web/package.json': scripts({
					preview: 'vite preview --port 4173',
					wait: 'wait-on http://127.0.0.1:8545',
					dev: 'ldenv vite --port @@PORT_WEB --strictPort 5173',
					serve: 'ipfs-emulator --only -d build -p 8080',
					lan: 'ldenv x --rpc http://ethereum.local:8545 --chain 31337',
				}),
			}),
		).toEqual([
			expect.stringContaining('web/package.json: script preview: --port 4173'),
			expect.stringContaining('web/package.json: script wait: 127.0.0.1:8545'),
			expect.stringContaining('web/package.json: script dev: 5173'),
		]);
	});

	it('flags a loopback URL port in a dev .env file and a compose file', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'.env': 'GRAPH_NODE_GRAPHQL=127.0.0.1:8000\n# URL=http://localhost:1\n',
				'web/.env.localhost': 'PUBLIC_SUBGRAPH_URL="//:8000/subgraphs"\n',
				'web/.env': 'PUBLIC_X="http://[::1]:7000"\nBLOCK_TIME=8545\n',
				'dev/docker-compose.yml':
					"ethereum: 'localhost:http://127.0.0.1:8546'\nports:\n  - '5001:5001'\n",
			}),
		).toEqual([
			expect.stringContaining('.env:1: 127.0.0.1:8000'),
			expect.stringContaining('web/.env.localhost:1: //:8000'),
			expect.stringContaining('web/.env:1: [::1]:7000'),
			expect.stringContaining('dev/docker-compose.yml:1: 127.0.0.1:8546'),
		]);
	});

	it('leaves the LAN box alone: a non-loopback host, a non-dev mode file', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'contracts/.env': 'ETH_NODE_URI_lan="http://ethereum.local:8545"\n',
				'web/.env.lan': 'PUBLIC_NODE_URL="//:8545"\n',
				'web/.env.sepolia': 'PUBLIC_X="http://localhost:8545"\n',
				'contracts/rocketh/config.ts':
					"rpcUrls: {default: {http: ['http://ethereum.local:8545']}},\n",
			}),
		).toEqual([]);
	});

	it('accepts a deliberate one marked `dev-ports: fixed <reason>`', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'.env':
					'# dev-ports: fixed, LD13 moves it\nIPFS_URL=http://127.0.0.1:5001\n',
				'web/.env.localhost':
					'PUBLIC_SUBGRAPH_URL="//:8000/x" # dev-ports: fixed, LD13 moves it\n',
				'dev/docker-compose.yml':
					"# dev-ports: fixed, LD13 moves it\nethereum: 'localhost:http://127.0.0.1:8546'\n",
				'dev/zellij.kdl':
					'pane command="graph" {\n\t// dev-ports: fixed, its own image\n\targs "--port" "8020"\n}\n',
			}),
		).toEqual([]);
		expect(
			check({
				'dev/ports.env': PORTS,
				'.env': '# dev-ports: fixed\nIPFS_URL=http://127.0.0.1:5001\n',
			}),
		).toEqual([expect.stringContaining('a marker needs its reason')]);
	});
});

describe('the literal rule, more forms', () => {
	it('flags 0.0.0.0, tcp:, --port= in a script and a port on a command line', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'web/package.json': scripts({
					a: 'serve --host 0.0.0.0:3000',
					b: 'wait-on tcp:8545',
					c: 'vite --port=4000',
				}),
				'dev/zellij.kdl': 'pane command="anvil --port 9545" {\n}\n',
			}),
		).toEqual([
			expect.stringContaining('script a: 0.0.0.0:3000'),
			expect.stringContaining('script b: tcp:8545'),
			expect.stringContaining('script c: --port 4000'),
			expect.stringContaining('dev/zellij.kdl:1: --port 9545'),
		]);
	});

	it('lets a marker on a line cover only that line', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'.env':
					'A=http://127.0.0.1:5001 # dev-ports: fixed, LD13 moves it\nB=http://127.0.0.1:8000\n',
			}),
		).toEqual([expect.stringContaining('.env:2: 127.0.0.1:8000')]);
	});
});

describe('a port in a code default is set where ldenv loads the service', () => {
	it('takes a marker with its reason, and skips comments', () => {
		const code = (marker: string) =>
			[
				"// e.g. env.EXAMPLE_URL ?? 'http://localhost:8545'",
				marker,
				"const A = env.A_URL ?? 'http://localhost:8545';",
				"const B = fooenv.B_URL ?? 'http://localhost:8545';",
			].join('\n');
		expect(
			check({
				'dev/ports.env': PORTS,
				'svc/x.ts': code('// dev-ports: fixed, a demo'),
			}),
		).toEqual([]);
		expect(
			check({'dev/ports.env': PORTS, 'svc/x.ts': code('// dev-ports: fixed')}),
		).toEqual([expect.stringContaining('a marker needs its reason')]);
		expect(check({'dev/ports.env': PORTS, 'svc/x.ts': code('')})).toEqual([
			expect.stringContaining('svc/x.ts:3: env.A_URL falls back'),
		]);
	});

	it('does not take a `#field` line above for a comment', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'svc/x.ts': [
					'#x = 1; // dev-ports: fixed, a demo',
					"const A = env.A_URL ?? 'http://127.0.0.1:8545';",
				].join('\n'),
				'.env':
					'#dev-ports: fixed, LD13 moves it\nIPFS_URL=http://127.0.0.1:5001\n',
			}),
		).toEqual([expect.stringContaining('svc/x.ts:2: env.A_URL falls back')]);
	});

	it("reads the package's .env.localhost for its LDENV_BASE_FOLDER", () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'svc/package.json': scripts({}),
				'svc/.env.localhost': 'LDENV_BASE_FOLDER=..\n',
				'.env.localhost': 'A_URL=http://127.0.0.1:${PORT_RPC}\n',
				'svc/x.ts': "const A = env.A_URL ?? 'http://localhost:8545';\n",
			}),
		).toEqual([]);
	});

	const SERVE = [
		"const APP_ORIGIN = env.NOTIFIER_APP_ORIGIN ?? 'http://localhost:5173';",
		"const RPC_URL = env.NOTIFIER_RPC_URL ?? 'http://127.0.0.1:8545';",
		"const DOC = env.DOC_URL ?? 'https://example.com:443/doc';",
		'const N = Number(env.RPC_NUMBER ?? 8545);',
	].join('\n');

	it('fails naming the variable when no loaded .env sets it', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'web/package.json': scripts({}),
				'web/.env': 'NOTIFIER_APP_ORIGIN="http://localhost:${PORT_WEB}"\n',
				'contracts/.env': 'NOTIFIER_RPC_URL="http://127.0.0.1:${PORT_RPC}"\n',
				'web/notifier/serve.ts': SERVE,
			}),
		).toEqual([
			expect.stringContaining(
				'web/notifier/serve.ts:2: env.NOTIFIER_RPC_URL falls back to http://127.0.0.1:8545',
			),
			expect.stringContaining(
				'web/notifier/serve.ts:4: env.RPC_NUMBER falls back to 8545',
			),
		]);
	});

	it('passes when the package .env or .env.localhost sets it', () => {
		expect(
			check({
				'dev/ports.env': PORTS,
				'web/package.json': scripts({}),
				'web/.env': 'NOTIFIER_APP_ORIGIN="http://localhost:${PORT_WEB}"\n',
				'web/.env.localhost':
					'NOTIFIER_RPC_URL="http://127.0.0.1:${PORT_RPC}"\nRPC_NUMBER=$PORT_RPC\n',
				'web/notifier/serve.ts': SERVE,
			}),
		).toEqual([]);
	});

	it("passes when the package's LDENV_BASE_FOLDER .env sets it", () => {
		const generate =
			"ETHEREUM_NODE: process.env.BOOKING_SERVICE_ETHEREUM_NODE || 'http://127.0.0.1:8545',\n";
		expect(
			check({
				'dev/ports.env': PORTS,
				'booking-service/package.json': scripts({}),
				'booking-service/.env': 'LDENV_BASE_FOLDER=..\n',
				'.env': 'BOOKING_SERVICE_ETHEREUM_NODE=http://127.0.0.1:${PORT_RPC}\n',
				'booking-service/generate.cjs': generate,
			}),
		).toEqual([]);
		expect(
			check({
				'dev/ports.env': PORTS,
				'booking-service/package.json': scripts({}),
				'.env': 'BOOKING_SERVICE_ETHEREUM_NODE=http://127.0.0.1:${PORT_RPC}\n',
				'booking-service/generate.cjs': generate,
			}),
		).toEqual([
			expect.stringContaining(
				'booking-service/generate.cjs:1: env.BOOKING_SERVICE_ETHEREUM_NODE falls back',
			),
		]);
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
