import {defineEnvVars} from '@sveltejs/kit/env';

/** The variable the account data's sync reads (`./index.ts`), gathered by `src/env.ts`. */
export const variables = defineEnvVars({
	PUBLIC_WAXDB_URL: {
		public: true,
		static: true,
		description:
			'The waxdb deployment the account data syncs through (`with/sync`). Empty: no sync, the data stays on each device.',
	},
});
