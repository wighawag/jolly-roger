import {spawnSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, describe, expect, it} from 'vitest';

/**
 * `scripts/fetch-stems.mjs` gives a CI checkout (one commit of one branch) what
 * `scripts/check-divergences.mjs` compares against, so a node keeping its own
 * `.offshoot-divergences` passes on CI for the reason it passes locally.
 *
 * IT RUNS THE REAL SCRIPTS on scratch repos: a PARENT, the node's ORIGIN (a
 * clone of the parent with its own commit, an `offshoot` config branch and a
 * second branch), and a CI clone of the origin made the way `actions/checkout`
 * makes one, `--depth 1` of one branch. The config names the parent by a
 * `file://` URL, which stands in for `github:owner/name`.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const made: string[] = [];

afterEach(() => {
	while (made.length > 0) {
		const dir = made.pop();
		if (dir) rmSync(dir, {recursive: true, force: true});
	}
});

const IDENTITY = ['-c', 'user.email=test@example.com', '-c', 'user.name=test'];

function git(cwd: string, args: string[]): string {
	const done = spawnSync('git', [...IDENTITY, ...args], {
		cwd,
		encoding: 'utf8',
	});
	if (done.status !== 0) {
		throw new Error(`git ${args.join(' ')} failed: ${done.stderr}`);
	}
	return done.stdout.trim();
}

function commit(dir: string, files: Record<string, string>, message: string) {
	for (const [file, content] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, file)), {recursive: true});
		writeFileSync(join(dir, file), content);
	}
	git(dir, ['add', '-A']);
	git(dir, ['commit', '-qm', message]);
}

/** The `offshoot` config branch, made with plumbing as offshoot-fanout does. */
function config(dir: string, value: unknown): void {
	const blob = spawnSync('git', ['hash-object', '-w', '--stdin'], {
		cwd: dir,
		input: JSON.stringify(value, null, 2),
		encoding: 'utf8',
	}).stdout.trim();
	const tree = spawnSync('git', ['mktree'], {
		cwd: dir,
		input: `100644 blob ${blob}\tfanout.config.json\n`,
		encoding: 'utf8',
	}).stdout.trim();
	const configCommit = git(dir, ['commit-tree', tree, '-m', 'config']);
	git(dir, ['update-ref', 'refs/heads/offshoot', configCommit]);
}

function run(dir: string, script: string) {
	const done = spawnSync('node', [join(dir, 'scripts', script)], {
		cwd: dir,
		encoding: 'utf8',
		env: {...process.env, OFFSHOOT_STEM_REFS: ''},
	});
	return {status: done.status, output: `${done.stdout}${done.stderr}`};
}

/**
 * A parent, the node's origin built on it with `stem` as its config's parent,
 * and a shallow single-branch clone of the origin's `main`.
 */
function tree(stem: (parent: string) => unknown) {
	const base = mkdtempSync(join(tmpdir(), 'fetch-stems-'));
	made.push(base);
	const parent = join(base, 'parent');
	const origin = join(base, 'origin');
	const ci = join(base, 'ci');

	mkdirSync(parent);
	git(parent, ['init', '-q', '-b', 'main', '.']);
	mkdirSync(join(parent, 'scripts'));
	for (const script of ['check-divergences.mjs', 'fetch-stems.mjs']) {
		cpSync(join(ROOT, 'scripts', script), join(parent, 'scripts', script));
	}
	commit(parent, {'a.ts': 'a\n', 'b.ts': 'b\n'}, 'parent: init');

	git(base, ['clone', '-q', parent, origin]);
	commit(
		origin,
		{'a.ts': 'mine\n', '.offshoot-divergences': 'a.ts  the node needs its a\n'},
		'node: its a',
	);
	git(origin, ['branch', 'with/extra']);
	config(origin, {stem: stem(parent), branches: {main: {}}});
	git(origin, ['remote', 'remove', 'origin']);

	git(base, [
		'clone',
		'-q',
		'--depth',
		'1',
		'--single-branch',
		'--branch',
		'main',
		`file://${origin}`,
		ci,
	]);
	return {parent, origin, ci};
}

describe('fetch-stems.mjs', () => {
	it('turns a CI checkout the divergence check refuses into one it passes', () => {
		const {ci} = tree((parent) => `file://${parent}`);

		const before = run(ci, 'check-divergences.mjs');
		expect(before.status, before.output).toBe(1);
		expect(before.output).toContain('fetch-stems.mjs');

		const fetched = run(ci, 'fetch-stems.mjs');
		expect(fetched.status, fetched.output).toBe(0);
		expect(git(ci, ['rev-parse', '--is-shallow-repository'])).toBe('false');
		// The config branch, the other branches (a node's in-repo stem), and the
		// parent's branch where check-divergences.mjs looks for a cross-repo stem.
		for (const ref of [
			'refs/remotes/origin/offshoot',
			'refs/remotes/origin/with/extra',
			'refs/remotes/stem/main',
		]) {
			expect(git(ci, ['rev-parse', '--verify', '-q', ref])).not.toBe('');
		}

		const after = run(ci, 'check-divergences.mjs');
		expect(after.status, after.output).toBe(0);
	});

	it('fetches the parent from the `stem` remote when the clone has one', () => {
		const {ci, parent} = tree(() => 'github:nobody/not-fetched');
		git(ci, ['remote', 'add', 'stem', parent]);

		const fetched = run(ci, 'fetch-stems.mjs');

		expect(fetched.status, fetched.output).toBe(0);
		expect(fetched.output).toContain('the stem remote');
		expect(run(ci, 'check-divergences.mjs').status).toBe(0);
	});

	it('fetches no parent at the root of the tree, and says so', () => {
		const {ci} = tree(() => null);

		const fetched = run(ci, 'fetch-stems.mjs');

		expect(fetched.status, fetched.output).toBe(0);
		expect(fetched.output).toContain('no parent');
		expect(
			spawnSync(
				'git',
				['rev-parse', '--verify', '-q', 'refs/remotes/stem/main'],
				{
					cwd: ci,
				},
			).status,
		).not.toBe(0);
	});

	it('stops on a parent it cannot fetch, with git saying why', () => {
		const {ci, parent} = tree((p) => `file://${p}`);
		rmSync(parent, {recursive: true, force: true});

		const fetched = run(ci, 'fetch-stems.mjs');

		expect(fetched.status, fetched.output).toBe(1);
		expect(fetched.output).toContain('failed');
	});
});
