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
	try {
		return json(readProject({root: join(process.cwd(), '..', 'contracts')}));
	} catch (cause) {
		error(500, `${(cause as Error).message}. Compile the contracts first`);
	}
};
