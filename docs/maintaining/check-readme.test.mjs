// node --test docs/maintaining/check-readme.test.mjs
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'check-readme.mjs');

const made = [];
after(() => made.forEach((dir) => rmSync(dir, {recursive: true, force: true})));

/** A throwaway git repo holding `files` (path -> content), all tracked. */
function repo(files) {
	const dir = mkdtempSync(join(tmpdir(), 'check-readme-'));
	made.push(dir);
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), {recursive: true});
		writeFileSync(join(dir, path), content);
	}
	const git = (...args) => execFileSync('git', args, {cwd: dir, stdio: 'pipe'});
	git('init', '-q');
	git('add', '-A');
	return dir;
}

function run(dir, ...files) {
	const done = spawnSync('node', [SCRIPT, dir, ...files], {encoding: 'utf8'});
	return {status: done.status, out: done.stdout + done.stderr};
}

const ROOT = JSON.stringify({
	scripts: {start: 'x', 'web:dev': 'x', verify: 'x', '--- DEV ---': ''},
	devDependencies: {localup: '^1'},
});
const WEB = JSON.stringify({name: 'the-web', scripts: {dev: 'x', check: 'x', 'test:e2e': 'x'}});
const BASE = {
	'AGENTS.md': '',
	'package.json': ROOT,
	'web/package.json': WEB,
	'.gitignore': 'web/build\n.localup\n*.local\n',
	'scripts/fetch-stems.mjs': '',
	'dev/ports.env': '',
};

test('a README naming only real scripts and paths passes', () => {
	const dir = repo({
		...BASE,
		'README.md': [
			'Run `pnpm i`, then `pnpm start` or `pnpm web:dev`; see `dev/ports.env`.',
			'```bash',
			'pnpm verify              # what CI runs',
			'pnpm --filter ./web test:e2e',
			'pnpm -F the-web check',
			'pnpm localup start --persistent',
			'node scripts/fetch-stems.mjs',
			'pnpm exec playwright install && pnpm run verify',
			'```',
			'The build is in `web/build/`, the ports in `.localup/env`, yours in `web/.env.local`.',
			'[the ports](dev/ports.env) and [elsewhere](https://example.com/web/nothing).',
		].join('\n'),
	});
	const {status, out} = run(dir, 'README.md');
	assert.equal(status, 0, out);
});

test('a script that exists nowhere fails, with the file and line', () => {
	const dir = repo({
		...BASE,
		'README.md':
			'intro\n\n```bash\npnpm onchain:dev\n```\nand `pnpm local_node` too\n' +
			'> a note\n>\n> ```bash\n> pnpm start:wezterm\n> ```\n',
	});
	const {status, out} = run(dir, 'README.md');
	assert.equal(status, 1, out);
	assert.match(out, /README\.md:4: .*onchain:dev/);
	assert.match(out, /README\.md:6: .*local_node/);
	assert.match(out, /README\.md:10: .*start:wezterm/);
});

test('a filtered script must be in the package the filter names', () => {
	const dir = repo({...BASE, 'README.md': '`pnpm --filter ./web verify`\n'});
	const {status, out} = run(dir, 'README.md');
	assert.equal(status, 1, out);
	assert.match(out, /verify.*web\/package\.json/);
});

test('a filter is a package name, or a path starting with a dot, as pnpm reads it', () => {
	const dir = repo({...BASE, 'README.md': '`pnpm -F web dev`\n'});
	const {status, out} = run(dir, 'README.md');
	assert.equal(status, 1, out);
	assert.match(out, /no such package/);
});

test('an unfiltered script may be another package\'s (a README says "from web/"), with a note', () => {
	const dir = repo({
		...BASE,
		'README.md': 'From `web/`: `pnpm check`.\n',
		'web/README.md': '`pnpm check` and `pnpm verify`\n',
	});
	const {status, out} = run(dir, 'README.md', 'web/README.md');
	assert.equal(status, 0, out);
	assert.match(out, /note: README\.md:1: .*check.*web\/package\.json only/);
	assert.doesNotMatch(out, /note: web\/README\.md/);
});

test('what it cannot decide is a note: pnpm\'s own verb, a path with a leading slash', () => {
	const dir = repo({
		...BASE,
		'README.md': '`pnpm deploy sepolia`, `pnpm install`, in `/onchain/evm` and `/web/package.json`, at `/demo`\n',
	});
	const {status, out} = run(dir, 'README.md');
	assert.equal(status, 0, out);
	assert.match(out, /note: README\.md:1: .*pnpm deploy/);
	assert.match(out, /note: README\.md:1: .*\/onchain\/evm/);
	assert.equal(out.match(/note:/g).length, 2, out);
});

test('pnpm\'s own verb is noted even where a script has its name; `pnpm run` means the script', () => {
	const contracts = JSON.stringify({name: 'the-contracts', scripts: {deploy: 'x'}});
	const dir = repo({
		...BASE,
		'contracts/package.json': contracts,
		'README.md':
			'`pnpm deploy sepolia`\n\n`pnpm run deploy sepolia`\n\n`pnpm run setup`\n\n`pnpm run localup`\n',
	});
	const {status, out} = run(dir, 'README.md');
	assert.equal(status, 1, out);
	assert.match(out, /note: README\.md:1: .*pnpm deploy.*pnpm's own/);
	assert.match(out, /note: README\.md:3: .*deploy.*contracts\/package\.json only/);
	assert.match(out, /README\.md:5: .*pnpm setup.*not a script of any/);
	assert.match(out, /README\.md:7: .*pnpm localup.*not a script of any/);
});

test('a banner key is not a script', () => {
	const dir = repo({...BASE, 'README.md': '`pnpm DEV`\n'});
	assert.equal(run(dir, 'README.md').status, 1);
});

test('a path whose first segment is the repo\'s must exist; others are not paths', () => {
	const dir = repo({
		...BASE,
		'README.md': [
			'`scripts/setMessage.ts` and `dev/ports.env:7` and `core/transaction/` and `a/b`.',
			'`origin/offshoot:fanout.config.json`, `web/src/<name>.ts`, `web/test/*.ts`.',
			'`index.md` and `./diagram.svg` are content; `AGENTS.md` and `UPDATING.md` are documents.',
		].join('\n'),
	});
	const {status, out} = run(dir, 'README.md');
	assert.equal(status, 1, out);
	assert.match(out, /README\.md:1: .*scripts\/setMessage\.ts/);
	assert.match(out, /README\.md:3: .*UPDATING\.md/);
	assert.equal(out.match(/README\.md:\d+:/g).length, 2, out);
});

test('a relative link is resolved from the file, and must exist', () => {
	const dir = repo({
		...BASE,
		'web/README.md':
			'[root](../README.md) [kit](src/lib/kit/README.md) [top](#tests) `![an example](./x.svg)`\n',
		'README.md': 'x\n',
	});
	const {status, out} = run(dir, 'web/README.md');
	assert.equal(status, 1, out);
	assert.match(out, /web\/README\.md:1: .*src\/lib\/kit\/README\.md/);
	assert.doesNotMatch(out, /\.\.\/README\.md|x\.svg/);
});

test('a path git ignores only as a directory passes without existing (a database folder)', () => {
	const dir = repo({
		...BASE,
		'web/notifier/.gitignore': '.data/\n',
		'web/notifier/serve.ts': '',
		'README.md': 'The databases are in `web/notifier/.data`; `web/notifier/.cache` is not a thing.\n',
	});
	const result = run(dir, 'README.md');
	assert.equal(result.status, 1, result.out);
	assert.doesNotMatch(result.out, /notifier\/\.data/);
	assert.match(result.out, /README\.md:1: `web\/notifier\/\.cache` does not exist/);
});

test('a document named as the text of a link to another site is that site\'s, not a path here', () => {
	const dir = repo({
		...BASE,
		'README.md': [
			'See [`README.pixi-js.md`](https://example.org/x/blob/b/README.pixi-js.md) and [`web/there.ts`](http://example.org/y).',
			'But `README.gone.md` alone, and [`README.local.md`](README.local.md), are named here.',
			'[`README.far.md`](https://example.org/README.far.md) there, and `README.far.md` here.',
		].join('\n'),
	});
	const result = run(dir, 'README.md');
	assert.equal(result.status, 1, result.out);
	assert.doesNotMatch(result.out, /pixi-js|there\.ts/);
	assert.match(result.out, /README\.md:2: `README\.gone\.md` does not exist/);
	assert.match(result.out, /README\.md:2: `README\.local\.md` does not exist/);
	assert.match(result.out, /README\.md:3: `README\.far\.md` does not exist/);
});

test('a file that is not there is an error, not a pass', () => {
	const dir = repo(BASE);
	assert.equal(run(dir, 'NOPE.md').status, 2);
});
