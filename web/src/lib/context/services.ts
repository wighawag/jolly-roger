import {derived, type Readable} from 'svelte/store';
// the optional services a deployment configures (`./app.env.ts`), read
// through the app's one door to the environment
import * as env from '#lib/kit/env.js';
import {resolveURLForThisPage} from '#lib/core/env/same-host.js';
import {TRIGGERS_SENDER} from '#lib/push/notifications.js';
import {
	acceptedMemory,
	createPushRegistration,
	type PushRegistration,
} from '#lib/push/registration.js';
import {
	pushConfig,
	notifiedAccount,
	pushServiceWorker,
	publicationSigner,
	type ConnectionLike,
	type PublicationSigning,
} from '#lib/push/sources.js';
import {appOrigin} from '#lib/core/connection/app-origin.js';
import {pushNeedsHomeScreen} from '#lib/core/install/index.js';
import {createMessaging, type Messaging} from '#lib/messaging/messaging.js';
import {MISSIV_SENDER} from '#lib/messaging/push-sender.js';
import {
	createNotificationSwitch,
	type NotificationSwitch,
} from '#lib/push/switch.js';
import {switchToAccount} from '#lib/messaging/other-account.js';
import {
	messagingAccount,
	messagingConfig,
	missivPushRecipient,
} from '#lib/messaging/sources.js';
import {
	serviceWorker as appServiceWorker,
	packagedPush,
	pushRecipients,
	notifications as inAppNotifications,
} from '#lib';
// the app's conversations within missiv's domain: the app names them
import {MESSAGING_NAMESPACE} from '#app-specific';
import type {AppContext, AppFactory, CoreServices} from './core.js';
import {canonicalURL} from '../../web-config.json';

/**
 * THE SERVICES AN APP KEEPS PER ACCOUNT OUTSIDE THE CHAIN, composed beside the
 * app's half (`#app-specific`) rather than inside it, so an app that replaces
 * that half (a game keeps its own) carries them unedited.
 *
 * `with/push-notifications` brings this subscription at the push server, which
 * every kind of notification of the app shares (DF19c); `with/messaging` the
 * chat room and direct messages on missiv, and their switch on that
 * subscription. What the app is notified OF stays in its own half: the
 * greetings' "notify me" is the demo's (`./app.ts`), built on the registration
 * this hands it.
 *
 * For the app's own world only (`core.ownWorld`): a world beside it (the
 * offline world's generated account) has nothing to offer (DF19a).
 */
export function createServices(core: CoreServices): ServicesMembers {
	const {connection} = core;
	// the BUILD's mode, as +layout.ts reads it (`$app/env`), not `#lib`'s
	// `dev`, which a `?dev` query sets too
	const dev = import.meta.env.DEV;
	const signedInAccount = notifiedAccount(
		connection as Readable<ConnectionLike>,
	);
	// a posted push for another account says so (QA F22): who is signed in,
	// in the app's own world (a world beside it would put its generated
	// account there, DF19a)
	if (typeof window !== 'undefined' && core.ownWorld) {
		pushRecipients.follow(derived(signedInAccount, ($a) => $a?.address));
		// with/messaging: a direct message's push names its recipient in
		// data.missiv (missiv 0.5), labelled too (QA F23)
		pushRecipients.readRecipientWith(missivPushRecipient);
	}
	// who this app is to them: the website, in a packaged app too
	const {origin, packaged, missing} = appOrigin(canonicalURL);
	// THIS SUBSCRIPTION AT THE PUSH SERVER, shared by every kind of
	// notification of the app (DF19c): each switch is a sender it accepts or
	// not, and the menu lists the account's places from it.
	const pushRegistration = createPushRegistration({
		config: core.ownWorld
			? pushConfig(
					{
						PUBLIC_PUSH_SERVER: resolveURLForThisPage(env.PUBLIC_PUSH_SERVER),
						PUBLIC_VAPID_PUBLIC_KEY: env.PUBLIC_VAPID_PUBLIC_KEY,
					},
					origin,
				)
			: undefined,
		// the services pushing to this app, as their tokens at the push server
		// name them: a subscription with no list accepts them all
		// (with/messaging: missiv, a direct message's push)
		senders: [TRIGGERS_SENDER, MISSIV_SENDER],
		account: signedInAccount,
		// the registration, or why there is none (off in dev, `+layout.ts`), so
		// a signed-in account is not told to sign in (QA F13)
		serviceWorker:
			packagedPush?.worker ??
			pushServiceWorker({
				registers: !dev || env.PUBLIC_ENABLE_SW_IN_DEV === 'true',
				dev,
				state: appServiceWorker,
				container:
					typeof navigator !== 'undefined'
						? navigator.serviceWorker
						: undefined,
			}),
		supported: packagedPush?.supported,
		permission: packagedPush?.permission,
		onlyWhileOpen: packagedPush?.onlyWhileOpen,
		label: packagedPush?.label,
		memory: packagedPush && acceptedMemory('push-accepted'),
		signOwnership: publicationSigner(connection as PublicationSigning),
		// what the line offers with no account: the same as a send does
		signIn: () => connection.ensureConnected(),
		// ONE ACCOUNT PER SUBSCRIPTION (QA F21): turning notifications on here
		// makes this subscription the current account's alone, so a browser
		// switched to another account stops receiving the previous one's pushes
		// (its direct messages included, which it could not read here). An app
		// that wants several accounts notified in one place sets false; the line
		// then offers both.
		replaceOtherAccounts: true,
		// AN IPHONE OR IPAD TAB gets push only from the app added to the Home
		// Screen, so the line says how instead of only that it cannot
		// (demo-fixes DF9). An app that does not want the nudge sets false.
		// A PACKAGED APP has its shell's push, or none: the line then says where
		// to have it (`#lib/push/packaged.js`).
		packagedApp: packaged ? (missing ? 'alone' : 'linked') : undefined,
		triggersInApp: env.PUBLIC_NOTIFIER_ANSWERS_APP === 'true',
		homeScreenHint: pushNeedsHomeScreen(
			typeof window !== 'undefined' ? window : undefined,
		),
	});

	// the app's own world only: a world beside it has no registration to keep
	if (core.ownWorld) packagedPush?.follow(pushRegistration);

	// MESSAGING (`with/messaging`): the domain's chat room and direct messages
	// on missiv, proven by the same delegate key and the same wallet signature as
	// the notifications (`#lib/messaging`, README.messaging.md). With
	// PUBLIC_MISSIV unset the panel says messaging is not configured.
	const messaging = createMessaging({
		// For the app's own world only, as the notifications: a world beside it
		// (the offline world's generated account) looks up no one at missiv and
		// leaves a clicked direct message to the app's own context (DF19a).
		config: core.ownWorld
			? missing && env.PUBLIC_MISSIV
				? 'no-website'
				: messagingConfig(
						{PUBLIC_MISSIV: resolveURLForThisPage(env.PUBLIC_MISSIV)},
						origin,
						MESSAGING_NAMESPACE,
					)
			: undefined,
		account: messagingAccount(connection as Readable<ConnectionLike>),
		signOwnership: publicationSigner(connection as PublicationSigning),
		// what the panel offers with no account, as the notifications line does
		signIn: () => connection.ensureConnected(),
		// a direct message's push, clicked, opens its conversation (QA F19), the
		// worker's click or the hand-off of its URL where no worker runs (QA F23);
		// in a packaged app, the shell's
		notificationClicks:
			packagedPush?.clicks ?? appServiceWorker.notificationClicks,
		// one for another account says so and offers the switch (QA F23), a
		// wallet asked for it, an email or social account signed out first (DF12)
		otherAccount: {
			notify: (notification) => inAppNotifications.add(notification),
			switchTo: (address) => switchToAccount(connection, address),
		},
	});

	// with/messaging: "notify me of direct messages", the messages pane's
	// switch: missiv's sender on this subscription, nothing more (DF19c)
	const messageNotifications = createNotificationSwitch(
		pushRegistration,
		MISSIV_SENDER,
	);

	return {pushRegistration, messaging, messageNotifications};
}

/**
 * What the services add to the context. `Context` (see `./types.ts`) is the
 * framework's members, the app's and these.
 */
export type ServicesMembers = {
	/**
	 * this subscription at the push server and the senders it accepts, shared
	 * by every switch and the menu's "Where you are notified" (DF19c)
	 */
	pushRegistration: PushRegistration;
	/** the chat room and direct messages (`with/messaging`) */
	messaging: Messaging;
	/** direct messages notified here: missiv's sender on this subscription (DF19c) */
	messageNotifications: NotificationSwitch;
};

/**
 * The app's factory with the services composed first and handed to it, as
 * `./index.ts` gives it to core: the app builds what it is notified of on the
 * same registration, and an app that needs none of them ignores the argument.
 */
export function withServices<App extends AppContext>(
	createApp: (core: CoreServices, services: ServicesMembers) => App,
): AppFactory<App & ServicesMembers> {
	return (core) => {
		const services = createServices(core);
		return {...createApp(core, services), ...services};
	};
}
