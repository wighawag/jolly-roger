import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The variable that turns ENS on, read by `routes/+layout.svelte`, which hands
 * it to `core/ens` as a parameter; gathered by `src/env.ts`.
 */
export const variables = defineEnvVars({
	PUBLIC_ENS_NODE_URL: {
		public: true,
		static: true,
		description:
			'The ENS RPC URL: set to enable ENS lookups, empty to disable ENS entirely.',
	},
});
