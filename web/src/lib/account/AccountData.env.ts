import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The variable the account data reads (`./AccountData.ts`), gathered by
 * `src/env.ts`.
 */
export const variables = defineEnvVars({
	PUBLIC_OPERATION_RETENTION_DAYS: {
		public: true,
		static: true,
		description:
			'Days to retain operations, even incomplete ones, before deletion (default: 7).',
	},
});
