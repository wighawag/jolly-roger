import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * missiv's origin, read by the services beside the app's half
 * (`./services.ts`), as the push notifications' (`./app.env.ts`,
 * `with/push-notifications`' file, which this branch leaves as it is),
 * gathered by `src/env.ts`. Empty,
 * the messaging panel says messaging is not configured (README.messaging.md).
 *
 * STATIC, as those are: a dynamic public variable makes Kit 3's built worker
 * import `_app/env.js`, which a classic-registered worker cannot (see
 * `./app.env.ts`).
 */
export const variables = defineEnvVars({
	PUBLIC_MISSIV: {
		public: true,
		static: true,
		description:
			"missiv's origin (its API under /api, its rooms' sockets beside it).",
	},
});
