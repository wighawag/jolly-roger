import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {error, json} from '@sveltejs/kit';
import {deployments} from '#lib/deployments-store.js';
import {ENABLED} from '#lib/debug/solidity/enabled.js';
import type {RequestHandler} from './$types';
import {sourcesOf} from './sources';

/**
 * What the Solidity debugger shows (`./sources.ts`), read at each request on the dev
 * server, so it follows an edit without a restart. A build that has the debugger writes
 * it once, as a file, and any other has none of it (`#lib/debug/solidity/enabled`).
 */
export const prerender = ENABLED;

export const GET: RequestHandler = async () => {
	if (!ENABLED) error(404, 'this build has no debugger');
	const root = join(process.cwd(), '..', 'contracts');
	if (!existsSync(root))
		error(
			404,
			'there is no `contracts` folder beside `web`, which is where the sources are read from',
		);
	try {
		return json(
			await sourcesOf({
				root,
				network: deployments.get().name,
				withProject: import.meta.env.DEV && !!import.meta.hot,
			}),
		);
	} catch (cause) {
		// not said to the page: it names folders of this machine
		console.error('[solidity debugger]', cause);
		error(
			500,
			'the build of the contracts could not be read. If they are not compiled yet, run `pnpm contracts:compile`. The dev server says why',
		);
	}
};
