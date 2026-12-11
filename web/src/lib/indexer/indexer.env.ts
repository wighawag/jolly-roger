import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The indexer's switch (`./switch.ts`), read by the module that composes an
 * indexed store (`context/app.ts` here), gathered by `src/env.ts`.
 */
export const variables = defineEnvVars({
	PUBLIC_INDEXER_ENABLED: {
		public: true,
		static: true,
		description:
			'Set to true to run the in-browser indexer; anything else runs every read by eth_call alone, with no worker.',
	},
});
