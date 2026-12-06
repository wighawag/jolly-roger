import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {describe, it, expect} from 'vitest';

/**
 * This repository, as a node of the template tree, still matches what it says
 * about its stem: `offshoot tree check <check>` for each check, configured by
 * the `tree` section of `offshoot.config.json` (offshoot's README, "Template
 * trees", says what each one compares).
 *
 * - omissions: every path `.offshoot-omissions` lists is absent, and every
 *   file dropped from the stem is listed.
 * - divergences: every shared file this node modifies is listed with its
 *   reason in `.offshoot-divergences`, and every listed file still differs.
 * - drift: no shared file is an old version of the stem's.
 * - imports: every relative or `#` import names a file that exists.
 *
 * Exit 2 is a visible SKIP with offshoot's reason (the root has no stem, a
 * node with no list of its own has nothing to compare); anything else must be
 * 0. Inside the tree a check FAILS when it cannot read the stem, rather than
 * pass without looking: in a fresh clone or CI, run
 * `pnpm exec offshoot tree fetch-stems` first.
 *
 * Template maintenance: `offshoot.config.json` excludes this file from a
 * project made with `npm create offshoot`, which has no stem to compare with.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

describe('offshoot tree', () => {
	for (const check of ['omissions', 'divergences', 'drift', 'imports']) {
		it(check, {timeout: 120_000}, (context) => {
			const done = spawnSync(
				'pnpm',
				['exec', 'offshoot', 'tree', 'check', check],
				{
					cwd: ROOT,
					encoding: 'utf8',
				},
			);
			const output = `${done.stdout}${done.stderr}${done.error ?? ''}`
				.replace(/\x1b\[[0-9;]*m/g, '')
				.trim();
			if (done.status === 2) {
				context.skip(output);
				return;
			}
			expect(done.status, output).toBe(0);
		});
	}
});
