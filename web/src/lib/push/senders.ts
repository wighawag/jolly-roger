/**
 * THE SERVICES THAT PUSH TO THIS APP, as their tokens at push-notification-server
 * name them (`PUSH_TOKENS` entries `<sender>@<domain>:<sha256>`, server 0.5):
 * a subscription accepts some of them, and a push reaches only the
 * subscriptions that accept its sender (demo-fixes DF19c). The app's
 * composition lists them (`context/services.ts`), the notifier's dev and e2e push
 * server names its tokens with them (`notifier/serve.ts`), and a deployment's
 * push server must name its tokens the same.
 */

/** The trigger service (etherfold's), which pushes a new greeting. */
export const TRIGGERS_SENDER = 'triggers';
