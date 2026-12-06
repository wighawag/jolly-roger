#!/usr/bin/env node
/**
 * Does a Markdown file name only scripts and paths that exist?
 *
 *     node docs/maintaining/check-readme.mjs <checkout> <file.md> [<file.md> ...]
 *
 * The maintainer's check behind "every script a README names exists" (the
 * review plan's TR4 and TR5): reveal-or-die's README named five `onchain:*`
 * scripts and a directory the repo did not have, and nothing said so. It lives
 * here, on jolly-roger `work`, and is run over a node's checkout (a preview
 * worktree); it is not a test the nodes carry.
 *
 * What it reads, in each file given (paths relative to the checkout):
 *
 *   - `pnpm <script>` in a code span or a fenced block, with `--filter`/`-F`,
 *     `-r` and `run` understood. With a filter the script must be in that
 *     package; without one it may be any package's (a README says "from
 *     `web/`"). A dependency's command (`pnpm localup start`) and pnpm's own
 *     verbs pass.
 *   - a path in a code span or a fenced block: a word with a `/` whose first
 *     segment exists at the root of the checkout (for a word starting with
 *     `.`, beside the file), or a bare document name in capitals
 *     (`AGENTS.md`). It must exist, or be ignored by git (a build output, a
 *     `.local` file, a folder ignored as `name/`). A word with a placeholder, a glob, a `ref:path` or a URL
 *     is not a path.
 *   - a relative Markdown link, resolved from the file. A code span that is
 *     the text of a link to another site names a file of that site
 *     ([`README.pixi-js.md`](https://...)), and is not read as a path.
 *
 * What it cannot decide is printed as a `note:` and does not fail the run; read
 * each one. A script that only another package has (the reader may not be in
 * that folder: bleeps' README said `pnpm dev`, which was only `web`'s), a word
 * that is also one of pnpm's own verbs (`pnpm deploy`, `pnpm setup`), and a
 * path written from the root with a leading slash that leads nowhere
 * (reveal-or-die's `/onchain/evm`, which may as well be a URL's path).
 *
 * Exit 0 when nothing is wrong, 1 with one `file:line: what` per finding, 2
 * when it could not look (no such checkout or file).
 */
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, join, normalize} from 'node:path';

const [root, ...files] = process.argv.slice(2);
if (!root || files.length === 0) {
	console.error('usage: check-readme.mjs <checkout> <file.md> [<file.md> ...]');
	process.exit(2);
}

function git(...args) {
	return spawnSync('git', args, {cwd: root, encoding: 'utf8'});
}

const tracked = git('ls-files', '--', 'package.json', '*/package.json');
if (tracked.status !== 0) {
	console.error(`${root} is not a git checkout`);
	process.exit(2);
}

/** Every tracked package.json: its directory ('' for the root), name, scripts, dependencies. */
const packages = tracked.stdout
	.split('\n')
	.filter((path) => path && !path.includes('node_modules/'))
	.map((path) => {
		const json = JSON.parse(readFileSync(join(root, path), 'utf8'));
		const scripts = Object.keys(json.scripts ?? {}).filter((key) => !/^[-_]/.test(key));
		const commands = Object.keys({...json.dependencies, ...json.devDependencies});
		return {dir: dirname(path) === '.' ? '' : dirname(path), name: json.name, scripts, commands};
	});

/** pnpm's verbs a README is likely to mean as a script of the repo. */
const AMBIGUOUS_VERBS = new Set(['deploy', 'setup']);

const PNPM_VERBS = new Set(
	(
		'i install add remove rm update up exec dlx create init why outdated audit publish pack link ' +
		'unlink rebuild store config prune dedupe import setup env self-update approve-builds patch ' +
		'patch-commit list ls root bin fetch licenses deploy help'
	).split(' '),
);

const rootPackage = packages.find((pkg) => pkg.dir === '') ?? packages[0];

function hasCommand(pkg, name) {
	return (
		pkg.commands.includes(name) || existsSync(join(root, pkg.dir, 'node_modules', '.bin', name))
	);
}

/** What is wrong with one `pnpm ...` command written in the folder `base`, or undefined. */
function checkPnpm(words, base, note) {
	let filter;
	let recursive = false;
	let run = false;
	let index = 0;
	for (; index < words.length; index++) {
		const word = words[index];
		if (word === '--filter' || word === '-F') filter = words[++index];
		else if (word.startsWith('--filter=')) filter = word.slice('--filter='.length);
		else if (word === '-C' || word === '--dir') index++;
		else if (word === '-r' || word === '--recursive') recursive = true;
		else if (word === 'run') run = true;
		else if (word.startsWith('-')) continue;
		else break;
	}
	const name = words[index]?.replace(/[`'",;.)]+$/, '');
	if (!name || /[<>$@{*]/.test(name)) return undefined;
	if (PNPM_VERBS.has(name) && !run) {
		// pnpm runs its own verb, whatever the scripts say (`pnpm run deploy` is the
		// script): worth a look when the text presents it as one of the repo's commands.
		if (AMBIGUOUS_VERBS.has(name)) {
			note(`\`pnpm ${name}\` is pnpm's own command, not a script (that would be \`pnpm run ${name}\`)`);
		}
		return undefined;
	}
	if (filter && !recursive) {
		// As pnpm reads it: a path when it starts with `.`, a package's NAME otherwise.
		const wanted = normalize(filter).replace(/\/$/, '');
		const pkg = packages.find((candidate) =>
			filter.startsWith('.') ? candidate.dir === wanted : candidate.name === filter,
		);
		if (!pkg) return `\`pnpm --filter ${filter}\`: no such package here (a name, or a path starting with ./)`;
		if (pkg.scripts.includes(name) || (!run && (hasCommand(pkg, name) || hasCommand(rootPackage, name)))) {
			return undefined;
		}
		return `\`${name}\` is not a script of ${join(pkg.dir, 'package.json')}`;
	}
	// `pnpm run x` runs a script only; `pnpm x` also a dependency's command.
	const holders = packages.filter(
		(pkg) => pkg.scripts.includes(name) || (!run && hasCommand(pkg, name)),
	);
	if (holders.length > 0) {
		const here = packages.find((pkg) => pkg.dir === base) ?? rootPackage;
		if (!holders.includes(here) && !holders.includes(rootPackage)) {
			const where = holders.map((pkg) => join(pkg.dir, 'package.json')).join(', ');
			note(`\`pnpm ${name}\` is a script of ${where} only: true from that folder, not from this file's`);
		}
		return undefined;
	}
	return `\`pnpm ${name}\`: not a script of any package.json here, nor a dependency's command`;
}

function ignored(path) {
	// Also as a directory: `.data/` in a .gitignore matches `web/notifier/.data/`
	// only, and a folder that is not there yet cannot be seen to be one.
	return [path, `${path}/`].some((form) => git('check-ignore', '-q', '--', form).status === 0);
}

/** What is wrong with a path named from the file in `base`, or undefined. */
function checkPath(word, base, {link = false, note = () => {}} = {}) {
	let path = word.replace(/^['"(]+/, '').replace(/['"),;.]+$/, '');
	path = path.replace(/:\d+([-,]\d+)*$/, '').replace(/#.*$/, '');
	if (!path || /[<>*$@{}:~|=]|\.\.\./.test(path) || /^(-|#)/.test(path)) return undefined;
	if (path.startsWith('/')) {
		// `/web`, `/onchain/evm`: a folder named from the root, or a URL's path.
		const inside = normalize(path.slice(1)).replace(/\/$/, '');
		if (!link && /^\/[\w.-]+\/[\w./-]+$/.test(path) && !existsSync(join(root, inside)) && !ignored(inside)) {
			note(`\`${path}\`: nothing at that path from the root, if it was meant as one`);
		}
		return undefined;
	}
	const fromRoot = normalize(path).replace(/\/$/, '');
	const fromFile = normalize(join(base, path)).replace(/\/$/, '');
	if (fromFile.startsWith('..')) return undefined;
	if (!link) {
		if (fromRoot.includes('/')) {
			const first = fromRoot.split('/')[0];
			const firstFromFile = fromFile.split('/').slice(0, base ? base.split('/').length + 1 : 1);
			const known =
				(first !== '..' && existsSync(join(root, first))) ||
				(path.startsWith('.') && existsSync(join(root, ...firstFromFile)));
			if (!known) return undefined;
		} else if (!/^[A-Z]{2,}[\w.-]*\.md$/.test(fromRoot)) {
			// A bare name is a path only when it reads as a document of the repo
			// (README.md, TEMPLATE-TREE.md): `index.md` is somebody's content.
			return undefined;
		}
	}
	const candidates = link || path.startsWith('.') ? [fromFile] : [fromRoot, fromFile];
	if (candidates.some((candidate) => existsSync(join(root, candidate)) || ignored(candidate))) {
		return undefined;
	}
	return `\`${path}\` does not exist`;
}

const findings = [];
const notes = [];
for (const file of files) {
	if (!existsSync(join(root, file))) {
		console.error(`${file}: no such file in ${root}`);
		process.exit(2);
	}
	const base = dirname(file) === '.' ? '' : dirname(file);
	let fenced = false;
	readFileSync(join(root, file), 'utf8')
		.split('\n')
		.forEach((quoted, at) => {
			// A block quote's content is read like any other (a fence inside a note).
			const line = quoted.replace(/^(\s*>)+ ?/, '');
			const report = (problem) => problem && findings.push(`${file}:${at + 1}: ${problem}`);
			const note = (remark) => notes.push(`note: ${file}:${at + 1}: ${remark}`);
			if (/^\s*(```|~~~)/.test(line)) {
				fenced = !fenced;
				return;
			}
			// A code span that is the text of a link to another site names a file
			// there ([`README.x.md`](https://...)), not one of this checkout.
			const here = line.replace(/\[`[^`]+`\]\([a-z][a-z0-9+.-]*:\/\/[^)\s]*\)/gi, '');
			const texts = fenced
				? [line.replace(/\s#\s.*$/, '')]
				: [...here.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
			for (const text of texts) {
				for (const part of text.split(/&&|\|\||[;|]/)) {
					const words = part.trim().split(/\s+/);
					while (/^(\$|[A-Z_][A-Z0-9_]*=\S*)$/.test(words[0] ?? '')) words.shift();
					if (words[0] === 'pnpm') report(checkPnpm(words.slice(1), base, note));
				}
				for (const word of text.split(/\s+/)) report(checkPath(word, base, {note}));
			}
			if (!fenced) {
				// A link written inside a code span is an example, not a link.
				for (const match of line.replace(/`[^`]*`/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
					const target = match[1];
					if (/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(target)) continue;
					report(checkPath(target, base, {link: true}));
				}
			}
		});
}

if (notes.length > 0) console.log([...new Set(notes)].join('\n'));
if (findings.length > 0) {
	console.error(findings.join('\n'));
	process.exit(1);
}
console.log(`ok: ${files.join(', ')}`);
