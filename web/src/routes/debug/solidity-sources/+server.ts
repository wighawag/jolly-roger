import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {error, json} from '@sveltejs/kit';
import {readProject} from 'solidity-debug-wasm/files';
import {ENABLED} from '#lib/debug/solidity/enabled.js';
import type {RequestHandler} from './$types';

/**
 * What the Solidity debugger shows: the sources of `contracts` as they were compiled
 * last, read from the build at each request, so they follow an edit without a restart.
 *
 * Served by the dev server alone. A production build is static files, and this is in none
 * of them unless the debugger is (`#lib/debug/solidity/enabled`).
 */
export const prerender = ENABLED;

export const GET: RequestHandler = () => {
	if (!ENABLED) error(404, 'this build has no debugger');
	const root = join(process.cwd(), '..', 'contracts');
	if (!existsSync(root))
		error(
			404,
			'there is no `contracts` folder beside `web`, which is where the sources are read from',
		);
	try {
		return json(readProject({root}));
	} catch (cause) {
		// not said to the page: it names folders of this machine
		console.error('[solidity debugger]', cause);
		error(
			500,
			'the build of the contracts could not be read. If they are not compiled yet, run `pnpm contracts:compile`. The dev server says why',
		);
	}
};
