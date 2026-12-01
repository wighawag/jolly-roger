import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The environment variables this app reads, as SvelteKit asks for them: a
 * `variables` object here, read through `$app/env/public` (which only
 * `src/lib/kit/env.ts` imports; everything else imports that module).
 *
 * NOT EDITED BY A DESCENDANT. Each module that reads a variable declares it in
 * a fragment beside it, a `*.env.ts` file under `src/lib` exporting its own
 * `variables` (`src/lib/service-worker.env.ts` here), and this file gathers
 * every fragment. A level of the template tree that adds a variable adds a
 * file, rather than modifying this shared one at every node that does.
 */
const fragments = import.meta.glob<Record<string, object>>(
	'./lib/**/*.env.ts',
	{eager: true, import: 'variables'},
);

export const variables = defineEnvVars(
	Object.assign({}, ...Object.values(fragments)),
);
