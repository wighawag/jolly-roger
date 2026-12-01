import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * missiv's origin, read by the app's half of the context (`./app.ts`) beside
 * the push notifications' services (`./app.env.ts`, `with/push-notifications`'
 * file, which this branch leaves as it is), gathered by `src/env.ts`. Empty,
 * the messaging panel says messaging is not configured (README.messaging.md).
 *
 * DYNAMIC, as those are: a service a deployment configures.
 */
export const variables = defineEnvVars({
	PUBLIC_MISSIV: {
		public: true,
		description:
			"missiv's origin (its API under /api, its rooms' sockets beside it).",
	},
});
