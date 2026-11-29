#!/usr/bin/env node
/**
 * Fetch what `check-divergences.mjs` compares against, into a clone that does
 * not have it yet: a CI checkout.
 *
 * ## Why a CI run needs this
 *
 * `actions/checkout` (and most CI checkouts) clones ONE commit of ONE branch.
 * There is then no `offshoot` branch holding `fanout.config.json`, no stem
 * branch, and no history to find a merge base in, so a node that keeps its own
 * `.offshoot-divergences` fails `web/test/offshoot-divergences.test.ts` with
 * "no ref given, no merge in progress, and no `offshoot` branch". That failure
 * is deliberate (the check refuses rather than passing when it cannot look), so
 * the answer is to give it what it looks at, not to skip it on CI.
 *
 * This template ships no CI configuration (see the root `package.json`), so a
 * node that adds one runs this after its checkout and before its tests:
 *
 *     - uses: actions/checkout@v5
 *     - run: node scripts/fetch-stems.mjs
 *
 * ## What it fetches
 *
 *   1. From `origin`, every branch into `refs/remotes/origin/*`, with the
 *      whole history (`--unshallow` when the clone is shallow): the `offshoot`
 *      config branch, a branch's in-repo stem (`with/local-signer` over `main`),
 *      and the history a merge base needs.
 *   2. When the node checked here (the list's last `[branch]` marker, else
 *      `main`, as `check-divergences.mjs` finds it) is fed from another repo
 *      (no in-repo `stem` in `fanout.config.json`), its parent's branch
 *      (`stemBranch`, else `main`) into `refs/remotes/stem/<branch>`, which is
 *      where `check-divergences.mjs` looks for a cross-repo stem. A node on an
 *      in-repo stem needs only step 1. The parent is
 *      the `stem` remote when the clone has one (local wiring overrides, as in
 *      offshoot-fanout), else the config's `stem` (`provider:owner/name`,
 *      `owner/name` for github, or a URL), fetched over https, so a public
 *      parent needs no credentials.
 *
 * At the root (`"stem": null`), or with no config branch at all, there is no
 * parent: it fetches step 1 only and says so. A fetch that fails stops it with
 * the failure, rather than leaving a check that then fails for a reason further
 * from the cause.
 */
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';

const LIST = '.offshoot-divergences';

const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const NC = '\x1b[0m';

const HOSTED = {
	github: 'https://github.com/',
	gitlab: 'https://gitlab.com/',
	bitbucket: 'https://bitbucket.org/',
};

function git(args, {allowFailure = false, quiet = true} = {}) {
	try {
		return execFileSync('git', args, {
			encoding: 'utf8',
			maxBuffer: 64 * 1024 * 1024,
			stdio: ['ignore', 'pipe', quiet ? 'pipe' : 'inherit'],
		}).trim();
	} catch (error) {
		if (allowFailure) return undefined;
		const detail = error.stderr ? `\n${String(error.stderr).trim()}` : '';
		refuse(`git ${args.join(' ')} failed${detail}`);
	}
}

function refuse(message) {
	console.error(`${RED}✗ ${message}${NC}`);
	process.exit(1);
}

/** The parent named in the config, as a URL git can fetch. */
function stemUrl(stem) {
	const text = String(stem).trim();
	if (text.includes('://') || text.startsWith('git@')) return text;
	const colon = text.indexOf(':');
	if (colon > 0) {
		const base = HOSTED[text.slice(0, colon).toLowerCase()];
		if (!base) refuse(`fanout.config.json names an unknown provider: ${text}`);
		return `${base}${text.slice(colon + 1)}.git`;
	}
	return `${HOSTED.github}${text}.git`;
}

const top = git(['rev-parse', '--show-toplevel'], {allowFailure: true});
if (!top) refuse('not inside a git repository');
process.chdir(top);

if (git(['remote', 'get-url', 'origin'], {allowFailure: true}) === undefined) {
	refuse('this clone has no `origin` remote to fetch the config branch from');
}

const shallow = git(['rev-parse', '--is-shallow-repository']) === 'true';
git([
	'fetch',
	'--quiet',
	'--no-tags',
	...(shallow ? ['--unshallow'] : []),
	'origin',
	'+refs/heads/*:refs/remotes/origin/*',
]);
console.log(
	`${GREEN}✓ origin: every branch${shallow ? ', with its whole history' : ''}${NC}`,
);

const text = git(['show', 'refs/remotes/origin/offshoot:fanout.config.json'], {
	allowFailure: true,
});
if (!text) {
	console.log(
		`${YELLOW}- origin has no \`offshoot\` branch holding fanout.config.json, so ` +
			`there is no parent to fetch${NC}`,
	);
	process.exit(0);
}
const config = JSON.parse(text);
if (config.stem === null || config.stem === undefined) {
	console.log(`${YELLOW}- the root of the tree ("stem": null): no parent${NC}`);
	process.exit(0);
}

// The node checked here, found as check-divergences.mjs finds it: the list's
// last `[branch]` marker, else `main`; a node the config does not list is
// checked against `main`'s stems there, so it is fetched for the same.
const list = existsSync(LIST) ? readFileSync(LIST, 'utf8') : '';
let node = 'main';
for (const raw of list.split('\n')) {
	const marker = /^\[([^\]]+)\]$/.exec(raw.replace(/#.*$/, '').trim());
	if (marker) node = marker[1].trim();
}
const branches = config.branches ?? {main: {}};
const entry = branches[node] ?? branches.main;
if (!entry || entry.stem) {
	console.log(
		`${YELLOW}- the node \`${node}\` grows from a branch of this repo, ` +
			`fetched above: no parent to fetch${NC}`,
	);
	process.exit(0);
}
const fromParent = [entry.stemBranch ?? 'main'];

const remote = git(['remote', 'get-url', 'stem'], {allowFailure: true});
const source = remote === undefined ? stemUrl(config.stem) : 'stem';
for (const branch of fromParent) {
	git([
		'fetch',
		'--quiet',
		'--no-tags',
		source,
		`+refs/heads/${branch}:refs/remotes/stem/${branch}`,
	]);
	console.log(
		`${GREEN}✓ stem/${branch} from ${remote === undefined ? source : `the stem remote (${remote})`}${NC}`,
	);
}
