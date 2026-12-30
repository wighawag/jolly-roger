/**
 * "NOTIFY ME" OF NEW GREETINGS, BOTH HALVES OF IT, AS ONE STORE.
 *
 * A greeting's push reaches an account only when two services agree to it:
 *
 * - push-notification-server holds THIS SUBSCRIPTION (this browser's Web Push
 *   subscription) for the account, accepting the trigger service's pushes:
 *   the registration of `./registration`, shared with every other kind of
 *   notification of the app, which this store switches for its sender
 *   (`triggers`, the name of the trigger service's token; demo-fixes DF19c);
 * - the trigger service (etherfold's, `@etherfold/platform-nodejs-triggers`)
 *   holds the account's TRIGGER (`/subscriptions`, a `kind` the operator
 *   declared, such as "a new greeting from anyone but me"), which this module
 *   registers itself with the same identity: the same key set and the same
 *   ownership signature, signed for the trigger service's origin.
 *
 * So the wallet is asked once, at most, and that is connect's to ensure: the
 * ownership signature is the account's `savedPublicKeyPublicationSignature`
 * (a hosted account's from sign-in; a wallet's once it answered, which
 * `@etherplay/connect` keeps on the persisted account), else
 * `signOwnership` (connect's `getSignatureForPublicKeyPublication`) is asked,
 * and connect keeps what the wallet answers, for the trigger registration, its
 * renewal on every later load and `disable()`. Nothing is cached here.
 *
 * OFF HERE IS NOT OFF EVERYWHERE (DF19c). `disable()` takes the sender off
 * this subscription only (and the subscription itself once it accepts no
 * sender of the app: the registration's rule). The account's trigger is
 * cancelled only when no subscription of the account accepts the sender any
 * more, which the registration tells (`whenNoneAccepts`), after this switch,
 * the menu's Remove or its "Stop all" alike.
 *
 * A trigger expires unless renewed (etherfold ADR-0012), so on load, once this
 * subscription is known to accept the sender, the trigger is registered again
 * (which renews it, or re-creates it if it expired), but only with a signature
 * already at hand: a page load never prompts the wallet.
 *
 * With no `config` (either service unset, R2 of the service-layers spec), the
 * store is `{status: 'not-configured'}` and its actions do nothing; off the
 * browser it is `loading`, for the page the browser then renders. What stands
 * in the way of push (no account, no worker, no push here, the Home Screen
 * hint) is the registration's to say, and this store says it as it does.
 *
 * Svelte-store-compatible, and works only while subscribed, as the push client
 * it wraps.
 */
import {derived, get, readable, writable, type Readable} from 'svelte/store';
import {
	fromDomainToOrigin,
	originPublicKeyPublicationMessage,
	REQUEST_SIGNATURE_HEADER,
	signRequest,
} from 'delegated-identity';
import {
	createPushRegistration,
	type NotifiedAccount,
	type PushRegistration,
	type PushServiceWorker,
} from './registration';
import {TRIGGERS_SENDER} from './senders';
import {
	createNotificationSwitch,
	switchState,
	type SwitchState,
} from './switch';

export type {
	NotifiedAccount,
	PushServiceWorker,
	WorkerAbsence,
} from './registration';

export {TRIGGERS_SENDER} from './senders';

export type NotificationsConfig = {
	/** push-notification-server's API root, e.g. `https://push.example/api` */
	pushServer: string;
	/** its VAPID public key (base64url) */
	vapidPublicKey: string;
	/**
	 * the API root of this app at the trigger service: its public origin and
	 * the app's prefix, e.g. `https://triggers.example/greetings` (one service
	 * hosts several apps, each at `/{app}/`, @etherfold/triggers 0.3)
	 */
	notifier: string;
	/** this app, as both services' configuration names it: a bare host or an origin */
	domain: string;
};

/**
 * Whether the account's trigger is registered: `unknown` until checked (or when
 * checking it would need a prompt), `checking` while it is renewed on load.
 */
export type TriggerStatus = 'unknown' | 'checking' | 'on' | 'off';

export type NotificationsState =
	| {status: 'not-configured'}
	| (Exclude<SwitchState, {status: 'not-configured'}> & {
			trigger: TriggerStatus;
	  });

export type Notifications = Readable<NotificationsState> & {
	/** Accepts the greetings here and registers the trigger (may prompt for permission, and once for the wallet's signature). */
	enable(): Promise<void>;
	/** As `enable()`, and this subscription leaves the app's other accounts. */
	switchHere(): Promise<void>;
	/** whether `enable()` from off makes this subscription the account's alone */
	readonly oneAccountPerDevice: boolean;
	/**
	 * Gets an account, the way a send does (connect's `ensureConnected`): what
	 * the line offers at `no-account`. Never rejects.
	 */
	signIn(): Promise<void>;
	/** Stops the greetings here; the trigger is cancelled once no subscription accepts them. */
	disable(): Promise<void>;
	acknowledgeError(): void;
};

export type NotificationsOptions = {
	/**
	 * undefined when either service is not configured; `'off-browser'` when they
	 * are but there is no page to subscribe (a server render), shown as loading
	 */
	config: NotificationsConfig | 'off-browser' | undefined;
	/** the trigger service's subscription kind this toggle registers */
	kind: string;
	/** the trigger service's sender name at the push server; `triggers` by default */
	sender?: string;
	/**
	 * The app's registration, shared with its other switches and the menu's
	 * list. Without it, this store makes its own from the options below, for
	 * the trigger service's sender alone.
	 */
	registration?: PushRegistration;
	account: Readable<NotifiedAccount>;
	/** what an own registration subscribes with */
	serviceWorker?: Readable<PushServiceWorker>;
	/** connect's `ensureConnected()`, for an own registration */
	signIn?: () => Promise<unknown>;
	/**
	 * The wallet's signature over the publication message, when the account
	 * carries none: `@etherplay/connect`'s `getSignatureForPublicKeyPublication`,
	 * which asks a wallet at most once per account and key set and keeps the
	 * answer on the account.
	 */
	signOwnership: (address: string, message: string) => Promise<`0x${string}`>;
	/** for an own registration: one account per subscription */
	replaceOtherAccounts?: boolean;
	fetch?: typeof fetch;
	permission?: () => NotificationPermission | undefined;
	supported?: () => boolean;
	/** for an own registration: the Home Screen hint (DF9) */
	homeScreenHint?: boolean;
	/** for an own registration: a packaged app */
	packagedApp?: 'linked' | 'alone';
	/**
	 * The trigger service answers a packaged app's own origin. It does not yet
	 * (etherfold's answers the website alone), so a packaged app offers no
	 * greetings, whatever else it is notified of, and says where to have them.
	 */
	answersPackagedApp?: boolean;
};

export function createNotifications(
	options: NotificationsOptions,
): Notifications {
	const sender = options.sender ?? TRIGGERS_SENDER;
	const config = options.config;
	const registration =
		options.registration ??
		createPushRegistration({
			config,
			senders: [sender],
			account: options.account,
			serviceWorker:
				options.serviceWorker ?? writable<PushServiceWorker>(undefined),
			signIn: options.signIn,
			signOwnership: options.signOwnership,
			replaceOtherAccounts: options.replaceOtherAccounts,
			fetch: options.fetch,
			permission: options.permission,
			supported: options.supported,
			homeScreenHint: options.homeScreenHint,
			packagedApp: options.packagedApp,
		});
	const toggle = createNotificationSwitch(registration, sender);

	if (!config || config === 'off-browser') {
		const state = derived(registration, ($registration): NotificationsState =>
			config && $registration.status !== 'not-configured'
				? {status: 'loading', trigger: 'unknown', busy: false}
				: {status: 'not-configured'},
		);
		const nothing = async () => {};
		return {
			subscribe: state.subscribe,
			enable: nothing,
			switchHere: nothing,
			oneAccountPerDevice: registration.oneAccountPerDevice,
			signIn: nothing,
			disable: nothing,
			acknowledgeError() {},
		};
	}

	if (registration.packagedApp && !options.answersPackagedApp) {
		const linked = registration.packagedApp === 'linked';
		const nothing = async () => {};
		return {
			subscribe: readable<NotificationsState>({
				status: 'unsupported',
				...(linked ? {hint: 'website'} : {}),
				packaged: true,
				trigger: 'unknown',
				busy: false,
			}).subscribe,
			enable: nothing,
			switchHere: nothing,
			oneAccountPerDevice: registration.oneAccountPerDevice,
			signIn: nothing,
			disable: nothing,
			acknowledgeError() {},
		};
	}

	// narrowed, for the closures below
	const services: NotificationsConfig = config;
	const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
	const appOrigin = fromDomainToOrigin(config.domain);

	function publicationOf(of: NonNullable<NotifiedAccount>) {
		return originPublicKeyPublicationMessage(appOrigin, of.keySet);
	}
	/** The signature at hand, the wallet NOT asked: the account's own. */
	function knownOwnership(of: NonNullable<NotifiedAccount>) {
		return of.ownershipSignature;
	}
	/** The account's own signature, or the signer's (which asks the wallet at most once). */
	async function ownershipOf(of: NonNullable<NotifiedAccount>) {
		return (
			of.ownershipSignature ??
			(await options.signOwnership(of.address, publicationOf(of)))
		);
	}

	// about ONE account: shown as `unknown` once the account is another
	type TriggerState = {
		of: NotifiedAccount;
		trigger: TriggerStatus;
		busy: boolean;
		error?: unknown;
	};
	const trigger = writable<TriggerState>({
		of: undefined,
		trigger: 'unknown',
		busy: false,
	});

	async function postTrigger(
		route: 'subscriptions' | 'subscriptions/cancel',
		of: NonNullable<NotifiedAccount>,
		ownershipSignature: `0x${string}`,
	) {
		const url = new URL(`${services.notifier}/${route}`);
		const body = JSON.stringify({
			address: of.address,
			domain: services.domain,
			keySet: {
				signing: {publicKey: of.keySet.signing.publicKey},
				encryption: {publicKey: of.keySet.encryption.publicKey},
			},
			ownershipSignature,
			kind: options.kind,
		});
		const signature = await signRequest(
			{serverOrigin: url.origin, method: 'POST', path: url.pathname, body},
			of.keySet.signing.privateKey,
		);
		const response = await doFetch(url.toString(), {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				[REQUEST_SIGNATURE_HEADER]: signature,
			},
			body,
		});
		if (!response.ok) {
			throw new Error(
				`the trigger service refused ${route} (${response.status}): ${await response.text()}`,
			);
		}
	}

	// the trigger goes once no subscription of the account takes its pushes:
	// after this toggle's disable(), the menu's Remove or "Stop all" (DF19c)
	let cancelled = false;
	registration.whenNoneAccepts(sender, async (of) => {
		cancelled = true;
		trigger.set({of, trigger: 'unknown', busy: true});
		try {
			await postTrigger('subscriptions/cancel', of, await ownershipOf(of));
			trigger.set({of, trigger: 'off', busy: false});
		} catch (error) {
			trigger.set({of, trigger: 'unknown', busy: false, error});
		}
	});

	let account: NotifiedAccount; // the latest, as the store last saw it
	// the account whose trigger was registered or renewed since it was loaded
	let renewedFor: NotifiedAccount;
	// an enable or disable is running: the load's renewal stays out of its way
	let acting = false;
	// the account a renewal was scheduled for, until it reports
	let renewing: NotifiedAccount;

	async function renew(of: NonNullable<NotifiedAccount>) {
		const signature = knownOwnership(of);
		if (!signature) {
			return; // it would need a prompt: left `unknown`
		}
		renewing = undefined;
		trigger.set({of, trigger: 'checking', busy: false});
		try {
			await postTrigger('subscriptions', of, signature);
			trigger.set({of, trigger: 'on', busy: false});
		} catch (error) {
			trigger.set({of, trigger: 'off', busy: false, error});
		}
	}

	const store = derived(
		[options.account, registration, trigger] as const,
		([$account, $registration, $trigger], set) => {
			account = $account;
			const line = switchState(registration, $registration, sender);
			if (line.status === 'not-configured') {
				set(line);
				return;
			}
			if (
				$account &&
				registration.accepts($registration, sender) &&
				!line.busy &&
				!acting &&
				renewedFor !== $account
			) {
				renewedFor = $account;
				if (knownOwnership($account)) {
					renewing = $account;
					// not from inside the derived store's own update
					queueMicrotask(() => void renew($account));
				}
			}
			const mine: Omit<TriggerState, 'of'> =
				$trigger.of === $account
					? $trigger
					: {
							// a renewal about to start shows as one, so nobody reads `unknown` as settled
							trigger: renewing === $account ? 'checking' : 'unknown',
							busy: false,
						};
			if (
				line.status === 'no-account' ||
				line.status === 'no-worker' ||
				(line.status === 'loading' && !$account)
			) {
				set({...line, trigger: 'unknown'});
				return;
			}
			if (line.status === 'unsupported') {
				set({...line, trigger: mine.trigger});
				return;
			}
			const error = mine.error ?? line.error;
			set({
				...line,
				trigger: mine.trigger,
				busy: line.busy || mine.busy,
				...(error ? {error} : {error: undefined}),
			});
		},
		{status: 'loading', trigger: 'unknown', busy: false} as NotificationsState,
	);

	async function enable(replaceOtherAccounts: boolean) {
		const of = account;
		if (!of) return;
		acting = true;
		renewedFor = of;
		try {
			const accepted = replaceOtherAccounts
				? await registration.accept(sender, {replaceOtherAccounts})
				: await registration.accept(sender);
			if (!accepted) {
				return; // the registration reports why
			}
			trigger.set({of, trigger: 'unknown', busy: true});
			try {
				await postTrigger('subscriptions', of, await ownershipOf(of));
				trigger.set({of, trigger: 'on', busy: false});
			} catch (error) {
				trigger.set({of, trigger: 'off', busy: false, error});
			}
		} finally {
			acting = false;
		}
	}

	return {
		subscribe: store.subscribe,
		oneAccountPerDevice: toggle.oneAccountPerDevice,

		enable: () => enable(false),
		switchHere: () => enable(true),
		signIn: () => toggle.signIn(),

		async disable() {
			const of = account;
			if (!of) return;
			acting = true;
			const before = get(trigger);
			const was = before.of === of ? before.trigger : 'unknown';
			trigger.set({of, trigger: was, busy: true});
			cancelled = false;
			try {
				await registration.refuse(sender);
			} finally {
				if (!cancelled) {
					// other subscriptions still take the greetings: the trigger stays
					trigger.set({of, trigger: was, busy: false});
				}
				acting = false;
			}
		},

		acknowledgeError() {
			toggle.acknowledgeError();
			trigger.update((state) => ({...state, error: undefined}));
		},
	};
}
