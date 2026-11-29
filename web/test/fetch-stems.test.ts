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
 * A parent, the node's origin built on it with `stem` as its config's parent
 * (`main`, and `with/extra` on the in-repo stem `main` with its own section),
 * a pull request's merge commit at `refs/pull/1/merge` that no branch holds,
 * and a shallow single-branch clone of the origin's `checkout` branch.
 */
function tree(stem: (parent: string) => unknown, checkout = 'main') {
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
	git(origin, ['checkout', '-q', '-b', 'with/extra']);
	commit(
		origin,
		{
			'b.ts': 'extra\n',
			'.offshoot-divergences':
				'a.ts  the node needs its a\n[with/extra]\nb.ts  the extra needs its b\n',
		},
		'extra: its b',
	);
	// a pull request from a fork into main: its merge commit is on no branch
	git(origin, ['checkout', '-q', '-b', 'fork', 'main']);
	commit(origin, {'own.ts': 'new\n'}, 'fork: a file of its own');
	git(origin, ['checkout', '-q', 'main']);
	git(origin, [
		'merge',
		'-q',
		'--no-ff',
		'-m',
		'Merge pull request #1',
		'fork',
	]);
	git(origin, ['update-ref', 'refs/pull/1/merge', 'HEAD']);
	git(origin, ['reset', '-q', '--hard', 'HEAD^']);
	git(origin, ['branch', '-q', '-D', 'fork']);
	config(origin, {
		stem: stem(parent),
		branches: {main: {}, 'with/extra': {stem: 'main'}},
	});
	git(origin, ['remote', 'remove', 'origin']);

	git(base, [
		'clone',
		'-q',
		'--depth',
		'1',
		'--single-branch',
		'--branch',
		checkout,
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

	it('fetches no parent for a node on an in-repo stem, and its check passes', () => {
		// the parent is gone: a fetch of it would fail
		const {ci, parent} = tree((p) => `file://${p}`, 'with/extra');
		rmSync(parent, {recursive: true, force: true});

		const fetched = run(ci, 'fetch-stems.mjs');

		expect(fetched.status, fetched.output).toBe(0);
		expect(fetched.output).toContain('no parent to fetch');
		const after = run(ci, 'check-divergences.mjs');
		expect(after.status, after.output).toBe(0);
	});

	it("gives a pull request's merge commit, on no branch, what its check needs", () => {
		const {ci, origin} = tree((p) => `file://${p}`);
		// as actions/checkout does for a pull request: that one commit, detached
		git(ci, [
			'fetch',
			'-q',
			'--depth',
			'1',
			`file://${origin}`,
			'+refs/pull/1/merge:refs/remotes/pull/1/merge',
		]);
		git(ci, ['checkout', '-q', '--detach', 'refs/remotes/pull/1/merge']);

		const fetched = run(ci, 'fetch-stems.mjs');
		expect(fetched.status, fetched.output).toBe(0);

		const after = run(ci, 'check-divergences.mjs');
		expect(after.status, after.output).toBe(0);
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
