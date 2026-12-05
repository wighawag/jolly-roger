import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {checkDevPanes} from '../../scripts/check-dev-panes.mjs';

/**
 * The dev stack's panes run through grun (ghostrun), not pnpm: a `pnpm run`
 * stays alive as long as its script (about 145 MB each, two per root script
 * that delegates to a package), grun becomes the command
 * (`scripts/check-dev-panes.mjs` says why). This holds the script to its rules
 * on small fixtures, then runs it on this repository.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function check(files: Record<string, string>): string[] {
	return checkDevPanes({
		files: Object.keys(files),
		read: (file: string) => files[file],
	});
}

function scripts(entries: Record<string, string>): string {
	return JSON.stringify({scripts: entries});
}

function pane(command: string, ...args: string[]): string {
	const list = args.map((arg) => JSON.stringify(arg)).join(' ');
	return `layout {\n\tpane name="p" command="${command}" {\n\t\targs ${list}\n\t}\n}\n`;
}

const CONTRACTS = scripts({
	'node:local':
		'ldenv -d localhost localup-ethereum node --port @@PORT_NODE -- hardhat node',
	'compile:watch': 'as-soon -w src grun compile',
	compile: 'hardhat compile',
	'deploy:watch':
		'wait-on ./generated && ldenv -m localhost as-soon -w generated -w deploy grun deploy:dev @@MODE @@',
	'deploy:dev': 'ldenv -d localhost grun :deploy:dev+export @@',
	':deploy:dev+export':
		'expand-vars hardhat --network $MODE deploy && expand-vars tsx x.ts',
});

const ROOT_SCRIPTS = scripts({
	'contracts:node:local': 'grun --filter ./contracts node:local',
	'contracts:compile:watch': 'grun --filter ./contracts compile:watch',
	'contracts:deploy:watch': 'grun --filter ./contracts deploy:watch',
	'web:dev': 'grun -C web dev',
});

const WEB = scripts({
	dev: 'ldenv -d localhost -w vite dev --port @@PORT_WEB @@',
});

function tree(extra: Record<string, string>): Record<string, string> {
	return {
		'package.json': ROOT_SCRIPTS,
		'contracts/package.json': CONTRACTS,
		'web/package.json': WEB,
		...extra,
	};
}

describe('a pane', () => {
	it('passes when it runs grun, through root scripts that delegate with grun', () => {
		expect(
			check(
				tree({
					'dev/zellij.kdl':
						pane('grun', 'contracts:node:local') +
						pane('grun', 'contracts:compile:watch') +
						pane('grun', 'contracts:deploy:watch', 'localhost') +
						pane('grun', 'web:dev'),
				}),
			),
		).toEqual([]);
	});

	it('fails when its command is pnpm', () => {
		expect(check(tree({'dev/zellij.kdl': pane('pnpm', 'web:dev')}))).toEqual([
			expect.stringContaining('dev/zellij.kdl:2: pane "p" runs pnpm'),
		]);
	});

	it('fails when ldrun or a bash pane starts pnpm', () => {
		expect(
			check(
				tree({
					'dev/a.kdl': pane(
						'ldrun',
						'pnpm',
						'contracts:deploy:watch',
						'@@MODE',
					),
					'dev/b.kdl': pane('bash', '-c', 'pnpm web:dev; ${SHELL-bash}'),
				}),
			),
		).toEqual([
			expect.stringContaining('dev/a.kdl:2: pane "p" runs pnpm'),
			expect.stringContaining('dev/b.kdl:2: pane "p" runs pnpm'),
		]);
		expect(
			check(
				tree({
					'dev/a.kdl': pane(
						'ldrun',
						'grun',
						'contracts:deploy:watch',
						'@@MODE',
					),
					'dev/b.kdl': pane('bash', '-c', 'grun web:dev; ${SHELL-bash}'),
				}),
			),
		).toEqual([]);
	});

	it('runs from the folder of its layout, a package layout from its package', () => {
		expect(
			check(tree({'contracts/zellij.kdl': pane('grun', 'deploy:watch')})),
		).toEqual([]);
		expect(
			check(tree({'contracts/zellij.kdl': pane('grun', 'web:dev')})),
		).toEqual([
			expect.stringContaining(
				'contracts/zellij.kdl:2: pane "p": no script "web:dev" in contracts',
			),
		]);
	});

	it('skips a commented-out pane', () => {
		expect(
			check(
				tree({
					'dev/zellij.kdl':
						'layout {\n\t// pane name="old" command="pnpm" {\n\t// \targs "web:dev"\n\t// }\n\t/-pane name="off" command="pnpm" {\n\t\targs "web:dev"\n\t}\n}\n',
				}),
			),
		).toEqual([]);
	});

	it('leaves other commands alone', () => {
		expect(
			check(
				tree({
					'dev/zellij.kdl':
						pane('anvil', '--port', '1') + pane('bash', '-c', '${SHELL-bash}'),
				}),
			),
		).toEqual([]);
	});
});

describe('the scripts a pane reaches', () => {
	it('fail when the long-lived command is pnpm (ldenv ... pnpm as-soon)', () => {
		const contracts = JSON.parse(CONTRACTS);
		contracts.scripts['deploy:watch'] =
			'wait-on ./generated && ldenv -m localhost pnpm as-soon -w generated -w deploy grun deploy:dev @@MODE @@';
		expect(
			check(
				tree({
					'contracts/package.json': JSON.stringify(contracts),
					'dev/zellij.kdl': pane('grun', 'contracts:deploy:watch'),
				}),
			),
		).toEqual([
			expect.stringContaining(
				'contracts#deploy:watch runs pnpm (`pnpm as-soon',
			),
		]);
	});

	it('fail when a watcher re-runs a script through pnpm', () => {
		const contracts = JSON.parse(CONTRACTS);
		contracts.scripts['compile:watch'] = 'as-soon -w src pnpm compile';
		expect(
			check(
				tree({
					'contracts/package.json': JSON.stringify(contracts),
					'dev/zellij.kdl': pane('grun', 'contracts:compile:watch'),
				}),
			),
		).toEqual([
			expect.stringContaining(
				'contracts#compile:watch runs pnpm (`pnpm compile`)',
			),
		]);
	});

	it('fail on pnpm in front of a binary, a level down', () => {
		const contracts = JSON.parse(CONTRACTS);
		contracts.scripts[':deploy:dev+export'] =
			'expand-vars pnpm hardhat --network $MODE deploy';
		expect(
			check(
				tree({
					'contracts/package.json': JSON.stringify(contracts),
					'dev/zellij.kdl': pane('grun', 'contracts:deploy:watch'),
				}),
			),
		).toEqual([
			expect.stringContaining(
				'contracts#:deploy:dev+export runs pnpm (`pnpm hardhat',
			),
		]);
	});

	it('fail on a root script that delegates through pnpm, in any form', () => {
		// grun runs a script line as written (ghostrun 0.3, D11): a pnpm in it is real pnpm
		for (const line of [
			'pnpm run --filter ./web dev',
			'pnpm --filter ./web dev',
			'pnpm -C web dev',
			'pnpm --dir web run dev',
			'pnpm --filter ./web --silent dev',
			'pnpm --filter ./web "dev"',
			'pnpm -F ./web dev',
			'pnpm --filter ./web dev && echo done',
		]) {
			const root = JSON.parse(ROOT_SCRIPTS);
			root.scripts['web:dev'] = line;
			expect(
				check(
					tree({
						'package.json': JSON.stringify(root),
						'dev/zellij.kdl': pane('grun', 'web:dev'),
					}),
				),
				line,
			).toEqual([expect.stringContaining('#web:dev runs pnpm')]);
		}
	});

	it('follow a delegation written with grun, -C or --filter', () => {
		const root = JSON.parse(ROOT_SCRIPTS);
		const web = JSON.parse(WEB);
		web.scripts.dev = 'pnpm vite dev';
		for (const line of ['grun -C web dev', 'grun --filter ./web dev']) {
			root.scripts['web:dev'] = line;
			expect(
				check(
					tree({
						'package.json': JSON.stringify(root),
						'web/package.json': JSON.stringify(web),
						'dev/zellij.kdl': pane('grun', 'web:dev'),
					}),
				),
				line,
			).toEqual([
				expect.stringContaining('web#dev runs pnpm (`pnpm vite dev`)'),
			]);
		}
	});

	it("read ~~ as ldenv's sequence only inside ldenv, a word for sh", () => {
		const contracts = JSON.parse(CONTRACTS);
		contracts.scripts['deploy:dev'] =
			'ldenv -d localhost grun :deploy:dev+export ~~ pnpm export @@';
		expect(
			check(
				tree({
					'contracts/package.json': JSON.stringify(contracts),
					'dev/zellij.kdl': pane('grun', 'contracts:deploy:watch'),
				}),
			),
		).toEqual([
			expect.stringContaining('contracts#deploy:dev runs pnpm (`pnpm export'),
		]);
		const root = JSON.parse(ROOT_SCRIPTS);
		root.scripts['contracts:deploy:watch'] =
			'grun --filter ./contracts deploy:watch $MODE ~~ grun export:dev $MODE ~~';
		expect(
			check(
				tree({
					'package.json': JSON.stringify(root),
					'dev/zellij.kdl': pane('grun', 'contracts:deploy:watch'),
				}),
			),
		).toEqual([]);
	});

	it('name a missing script', () => {
		expect(check(tree({'dev/zellij.kdl': pane('grun', 'nope')}))).toEqual([
			expect.stringContaining(
				'dev/zellij.kdl:2: pane "p": no script "nope" in the root package',
			),
		]);
	});
});

describe('this repository', () => {
	it('runs every pane through grun, with no pnpm left alive', () => {
		const done = spawnSync('node', [`${ROOT}scripts/check-dev-panes.mjs`], {
			cwd: ROOT,
			encoding: 'utf8',
		});
		expect(done.stderr).toBe('');
		expect(done.status).toBe(0);
	});
});
