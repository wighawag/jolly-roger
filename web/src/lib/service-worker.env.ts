import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The variables the service worker's registration reads (`routes/+layout.ts`),
 * gathered by `src/env.ts`.
 */
export const variables = defineEnvVars({
	PUBLIC_ENABLE_SW_IN_DEV: {
		public: true,
		static: true,
		description:
			'Set to true to register the service worker in dev mode (default: off, so HMR is not intercepted by its cache).',
	},
});
