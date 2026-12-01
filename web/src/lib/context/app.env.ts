import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The push notifications' three services, read by the app's half of the
 * context (`./app.ts`), gathered by `src/env.ts`. All three, or the demo says
 * notifications are not configured (README.push-notifications.md).
 *
 * DYNAMIC, not static, as they were (`$env/dynamic/public` until SvelteKit 3):
 * services a deployment configures, read when the app starts rather than
 * inlined into the bundle.
 */
export const variables = defineEnvVars({
	PUBLIC_PUSH_SERVER: {
		public: true,
		description:
			"push-notification-server's API root (e.g. https://push.example/api).",
	},
	PUBLIC_VAPID_PUBLIC_KEY: {
		public: true,
		description: "The push server's VAPID public key.",
	},
	PUBLIC_NOTIFIER: {
		public: true,
		description:
			"This app's API root at the trigger service (e.g. https://triggers.example/greetings).",
	},
});
