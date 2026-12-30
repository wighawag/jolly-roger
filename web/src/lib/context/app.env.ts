import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The push notifications' three services, read by the services beside the
 * app's half (`./services.ts`: the push server and its VAPID key) and by the
 * app's half (`./app.ts`: the trigger service), gathered by `src/env.ts`. All three, or the demo says
 * notifications are not configured (README.push-notifications.md).
 *
 * STATIC, like every variable of this app, though they were read dynamically
 * before SvelteKit 3. A static build fixes a dynamic public variable at build
 * time anyway (prerendered into `_app/env.js`), and Kit 3 makes the built
 * service worker `import` that file once any public variable is dynamic, which
 * a worker registered as a classic script (`core/service-worker`) cannot do:
 * it stopped registering at all.
 */
export const variables = defineEnvVars({
	PUBLIC_PUSH_SERVER: {
		public: true,
		static: true,
		description:
			"push-notification-server's API root (e.g. https://push.example/api).",
	},
	PUBLIC_VAPID_PUBLIC_KEY: {
		public: true,
		static: true,
		description: "The push server's VAPID public key.",
	},
	PUBLIC_NOTIFIER: {
		public: true,
		static: true,
		description:
			"This app's API root at the trigger service (e.g. https://triggers.example/greetings).",
	},
	PUBLIC_NOTIFIER_ANSWERS_APP: {
		public: true,
		static: true,
		description:
			"`true` when the trigger service also lists the packaged app's own origin (http://127.0.0.1:<port>): the app then has the account's own notifications too.",
	},
});
