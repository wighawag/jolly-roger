/**
 * THIS SUBSCRIPTION AT THE PUSH SERVER, AND WHICH SENDERS IT ACCEPTS: the one
 * store every switch of the app shares (demo-fixes DF19c).
 *
 * push-notification-server (0.5) keeps, per Web Push subscription of an
 * account (a browser, a Home Screen app, a webview app), the SENDERS it
 * accepts: each service pushing to the app holds a token naming it (here
 * `triggers`, the trigger service, and from `with/messaging` `missiv`), and a
 * push reaches only the subscriptions that accept its sender. So each kind of
 * notification is a switch over ONE subscription, and turning one off leaves
 * the others: this store wraps `@push-notification/client` ONCE per app, and
 * the switches (`./switch`, the greetings toggle of `./notifications`, the
 * messages pane's) and the menu's list (`./places`) all read and change it.
 *
 * `accept(sender)` registers this subscription with the sender among those it
 * accepts (subscribing first when there is none); `refuse(sender)` removes it,
 * and the subscription itself once it accepts no sender of the app. The client
 * REPLACES the list on each write, and a subscription registered before
 * senders existed accepts every one (`senders: null`), so this always writes
 * the whole list it wants, reading `null` as all the app's `senders`.
 *
 * A sender may need to know when NO subscription of the account accepts it any
 * more (the trigger service's trigger, which would otherwise push to nowhere
 * until it expires): `whenNoneAccepts(sender, hook)`. After a refusal or a
 * `remove(id)` the account's list is read, and each such sender that no
 * subscription left accepts has its hook called; after `removeAll()` every
 * hook is, as no subscription is left.
 *
 * WHAT STANDS IN THE WAY is said here, once, for every switch: `no-account`
 * for no account (`signIn()` gets one), `no-worker` for an account on a page
 * with no service worker to subscribe (the reason in `worker`), `loading`
 * while it may still come, `unsupported` for a browser with no push, with
 * `hint: 'home-screen'` where the app says the Home Screen app gets it (DF9),
 * or `hint: 'website'` in a packaged app, which has none whatever it runs in.
 * With no `config` the store is `{status: 'not-configured'}` and its actions
 * do nothing; off the browser (`'off-browser'`) it is `loading`.
 *
 * ONE ACCOUNT PER SUBSCRIPTION (QA F21), when the app asks for it
 * (`replaceOtherAccounts`): registering here from off removes this
 * subscription's registrations for the app's other accounts, which
 * `otherAccounts` names meanwhile.
 *
 * A 409 from the server (the account has the most subscriptions it may have)
 * is reported as `PlacesFullError`, which says where to remove one.
 *
 * Svelte-store-compatible, and works only while subscribed, as the push client
 * it wraps.
 */
import {derived, get, readable, writable, type Readable} from 'svelte/store';
import {
	createPushNotifications,
	type ListedSubscription,
	type PushStatus,
} from '@push-notification/client';
import type {KeySet} from 'delegated-identity';

export type {ListedSubscription};

/** The push server, as the registration needs it. */
export type PushRegistrationConfig = {
	/** push-notification-server's API root, e.g. `https://push.example/api` */
	pushServer: string;
	/** its VAPID public key (base64url) */
	vapidPublicKey: string;
	/** this app, as the server's tokens name it: a bare host or an origin */
	domain: string;
};

/** The account notifications are addressed to (the wallet), and its key set in the app. */
export type NotifiedAccount =
	| {
			address: `0x${string}`;
			/**
			 * the account's key set in this app (connect's `account.keySet`): its
			 * Ed25519 signing key signs each request, and only the two public keys
			 * are sent
			 */
			keySet: KeySet;
			/** the wallet's signature over the publication message, when the app holds it */
			ownershipSignature?: `0x${string}`;
	  }
	| undefined;

/**
 * The app's service worker, as the push half needs it: its registration once
 * ready, `undefined` while it may still come, or why none will come:
 * `'off-in-dev'` when the page registers none (vite dev, unless
 * `PUBLIC_ENABLE_SW_IN_DEV=true`), `'failed-in-dev'` when it tried in dev and
 * failed (dev registers a MODULE worker, which only Chromium runs: Firefox
 * refuses it), `'unavailable'` when it tried and failed or stood aside.
 */
export type PushServiceWorker =
	ServiceWorkerRegistration | WorkerAbsence | undefined;
export type WorkerAbsence = 'off-in-dev' | 'failed-in-dev' | 'unavailable';

/** How many subscriptions push-notification-server keeps per account and app. */
export const MAX_PLACES = 20;

/** The 21st subscription of an account, refused (409): says where to remove one. */
export class PlacesFullError extends Error {
	constructor(readonly cause?: unknown) {
		super(
			`You are notified in ${MAX_PLACES} places already: remove one under Where you are notified in the menu.`,
		);
		this.name = 'PlacesFullError';
	}
	/** what a line shows of it (`String(error)`): the message alone */
	override toString() {
		return this.message;
	}
}

function friendly(error: unknown): unknown {
	return error instanceof Error &&
		/^register failed \(409\)/.test(error.message)
		? new PlacesFullError(error)
		: error;
}

/** Where the account can be notified, when it cannot be here. */
export type PushElsewhere = 'home-screen' | 'website';

export type RegistrationState =
	| {status: 'not-configured'}
	| {
			/**
			 * this subscription's, as @push-notification/client reports it, except
			 * that `no-account` means no account here, and `no-worker` an account
			 * on a page with no service worker to subscribe
			 */
			status: PushStatus | 'no-worker';
			/** with `no-worker`: why there is none */
			worker?: WorkerAbsence;
			/** with `unsupported`: where push is to be had, the Home Screen app or the website */
			hint?: PushElsewhere;
			/** an action is running */
			busy: boolean;
			/** the last failure, until acknowledged */
			error?: unknown;
			/** the OTHER accounts (lowercased) this subscription is registered for in the app */
			otherAccounts?: string[];
			/**
			 * with `on`: the senders this subscription accepts for the account,
			 * every sender of the app when the server keeps no list
			 */
			accepted?: string[];
			/** this subscription's id, as `list()` names it */
			subscriptionId?: string;
	  };

export type PushRegistration = Readable<RegistrationState> & {
	/** the app's senders, the names of the tokens its services push with */
	readonly senders: readonly string[];
	/** the account it registers for, as the app gave it */
	readonly account: Readable<NotifiedAccount>;
	/** whether `accept` from off makes this subscription the account's alone */
	readonly oneAccountPerDevice: boolean;
	/**
	 * This is a packaged app, where the account's places are not managed: ending
	 * the last one cancels its trigger, at a service that answers the website only.
	 */
	readonly packagedApp?: boolean;
	/**
	 * Registers this subscription with `sender` among those it accepts,
	 * subscribing first when needed (may prompt for permission, and once for
	 * the wallet's signature); with `replaceOtherAccounts` (this call's, else
	 * the app's when registering from off) it leaves the app's other accounts.
	 * Resolves whether it now accepts `sender`; a failure is in `error`.
	 */
	accept(
		sender: string,
		options?: {replaceOtherAccounts?: boolean},
	): Promise<boolean>;
	/**
	 * Takes `sender` off this subscription's list, removing the subscription
	 * once it accepts no sender of the app, then calls the sender's
	 * `whenNoneAccepts` hook if no subscription of the account accepts it.
	 * Resolves false on a failure (in `error`).
	 */
	refuse(sender: string): Promise<boolean>;
	/** The account's subscriptions in the app, the last seen first, this one `current`. Throws on failure. */
	list(): Promise<ListedSubscription[]>;
	/** Removes one of the account's subscriptions (this one included), then the hooks. */
	remove(id: string): Promise<void>;
	/** Removes every subscription of the account in the app, then the hooks. */
	removeAll(): Promise<void>;
	/** Called with the account when no subscription of it accepts `sender` any more. */
	whenNoneAccepts(
		sender: string,
		hook: (account: NonNullable<NotifiedAccount>) => Promise<void>,
	): void;
	/** Gets an account (connect's `ensureConnected`); a cancel is no error. */
	signIn(): Promise<void>;
	acknowledgeError(): void;
	/** Whether the state says this subscription accepts `sender`. */
	accepts(state: RegistrationState, sender: string): boolean;
};

export type PushRegistrationOptions = {
	/**
	 * undefined when the push server is not configured; `'off-browser'` when it
	 * is but there is no page to subscribe (a server render), shown as loading
	 */
	config: PushRegistrationConfig | 'off-browser' | undefined;
	/** the app's senders: what a subscription with no list accepts */
	senders: readonly string[];
	account: Readable<NotifiedAccount>;
	serviceWorker: Readable<PushServiceWorker>;
	/** connect's `ensureConnected()`, to the app's target step */
	signIn?: () => Promise<unknown>;
	/**
	 * The wallet's signature over the publication message, when the account
	 * carries none: `@etherplay/connect`'s `getSignatureForPublicKeyPublication`.
	 */
	signOwnership: (address: string, message: string) => Promise<`0x${string}`>;
	/** One account per subscription (push-notification-server's option). Default false. */
	replaceOtherAccounts?: boolean;
	/** how the account's list names this subscription; the client's default otherwise */
	label?: string;
	fetch?: typeof fetch;
	permission?: () => NotificationPermission | undefined;
	supported?: () => boolean;
	/**
	 * This browser gets push only from the app added to the Home Screen (an
	 * iPhone or iPad tab, `pushNeedsHomeScreen` of #lib/core/install): with
	 * `unsupported`, the state then carries `hint: 'home-screen'` (DF9).
	 */
	homeScreenHint?: boolean;
	/**
	 * This is a packaged app (`#lib/core/connection/app-origin.js`): a page in a
	 * WebView has no push, whatever it seems to offer, so the state is
	 * `unsupported`, with `hint: 'website'` when it has a website (`'linked'`),
	 * where the same account can have it.
	 */
	packagedApp?: 'linked' | 'alone';
};

const nothing = async () => {};

export function createPushRegistration(
	options: PushRegistrationOptions,
): PushRegistration {
	const senders = [...options.senders];
	const oneAccountPerDevice = !!options.replaceOtherAccounts;
	const accepts = (state: RegistrationState, sender: string) =>
		state.status === 'on' && !!state.accepted?.includes(sender);
	const config = options.config;
	if (!config || config === 'off-browser') {
		const state = readable<RegistrationState>(
			config ? {status: 'loading', busy: false} : {status: 'not-configured'},
		);
		return {
			subscribe: state.subscribe,
			senders,
			account: options.account,
			oneAccountPerDevice,
			packagedApp: !!options.packagedApp,
			accept: async () => false,
			refuse: async () => false,
			list: async () => [],
			remove: nothing,
			removeAll: nothing,
			whenNoneAccepts() {},
			signIn: nothing,
			acknowledgeError() {},
			accepts,
		};
	}

	// the one check of push support, the push client's and the store's
	const elsewhere: PushElsewhere | undefined =
		options.packagedApp === 'linked'
			? 'website'
			: options.homeScreenHint && !options.packagedApp
				? 'home-screen'
				: undefined;
	const pushSupported =
		(options.packagedApp ? () => false : options.supported) ??
		(() =>
			typeof navigator !== 'undefined' &&
			'serviceWorker' in navigator &&
			'PushManager' in globalThis);

	const push = createPushNotifications({
		serverEndpoint: config.pushServer,
		vapidPublicKey: config.vapidPublicKey,
		domain: config.domain,
		account: options.account,
		// the client knows a registration or none: an absence is none to it
		serviceWorker: derived(options.serviceWorker, ($worker) =>
			typeof $worker === 'string' ? undefined : $worker,
		),
		signOwnership: options.signOwnership,
		fetch: options.fetch,
		permission: options.permission,
		supported: pushSupported,
		replaceOtherAccounts: options.replaceOtherAccounts,
		label: options.label,
	});

	// this store's own part: the list read and the hooks run after an action
	const own = writable<{busy: boolean; error?: unknown}>({busy: false});

	let account: NotifiedAccount; // the latest, as the store last saw it

	const store = derived(
		[options.account, push, own, options.serviceWorker] as const,
		([$account, $push, $own, $worker], set) => {
			account = $account;
			const error = friendly($own.error ?? $push.error);
			if (
				$push.status === 'unsupported' ||
				// the client checks only once an account comes: with no account, an
				// iPhone tab gets the steps now, not a "sign in" for push it cannot get
				((elsewhere || options.packagedApp) && !$account && !pushSupported())
			) {
				set({
					status: 'unsupported',
					...(elsewhere ? {hint: elsewhere} : {}),
					busy: false,
				});
				return;
			}
			if (!$account && $push.status === 'loading') {
				// the client checks only once its account or worker CHANGES, so with
				// neither from the start (dev, no wallet) it would load forever
				set({status: 'no-account', busy: false});
				return;
			}
			if ($account && $push.status === 'no-account') {
				// the client's `no-account` with an account: no registration (yet)
				set(
					typeof $worker === 'string'
						? {status: 'no-worker', worker: $worker, busy: false}
						: {status: 'loading', busy: false},
				);
				return;
			}
			set({
				status: $push.status,
				busy: $push.busy || $own.busy,
				...(error ? {error} : {}),
				otherAccounts: $push.otherAccounts,
				...($push.status === 'on' ? {accepted: $push.senders ?? senders} : {}),
				...($push.subscriptionId ? {subscriptionId: $push.subscriptionId} : {}),
			});
		},
		{status: 'loading', busy: false} as RegistrationState,
	);

	const hooks = new Map<
		string,
		(account: NonNullable<NotifiedAccount>) => Promise<void>
	>();

	/** The senders the subscription accepts while on, `null` read as all the app's. */
	function acceptedNow(): string[] | undefined {
		const state = get(push);
		return state.status === 'on' ? (state.senders ?? senders) : undefined;
	}

	/** Runs the hooks of the senders no subscription of the account accepts any more. */
	async function settleSenders(
		of: NonNullable<NotifiedAccount>,
		which: string[],
	) {
		const watched = which.filter((sender) => hooks.has(sender));
		if (watched.length === 0) return;
		const listed = await push.list();
		for (const sender of watched) {
			const accepted = listed.some(
				(subscription) =>
					subscription.senders === null ||
					subscription.senders.includes(sender),
			);
			if (!accepted) {
				await hooks.get(sender)!(of);
			}
		}
	}

	/** Runs the client's actions, then the hooks; a failure goes to `error`. */
	async function act(
		action: (of: NonNullable<NotifiedAccount>) => Promise<void>,
		settle: (of: NonNullable<NotifiedAccount>) => Promise<void>,
	): Promise<boolean> {
		const of = account;
		if (!of) return false;
		own.set({busy: true});
		let error: unknown;
		try {
			await action(of);
			if (get(push).error) return false; // the client reports why
			await settle(of);
			return true;
		} catch (failure) {
			error = failure;
			return false;
		} finally {
			own.set({busy: false, ...(error ? {error} : {})});
		}
	}

	return {
		subscribe: store.subscribe,
		senders,
		account: options.account,
		oneAccountPerDevice,
		packagedApp: !!options.packagedApp,
		accepts,

		async accept(sender, acceptOptions) {
			const of = account;
			if (!of) return false;
			const accepted = acceptedNow();
			const replace = acceptOptions?.replaceOtherAccounts;
			own.set({busy: true});
			let error: unknown;
			try {
				if (accepted && !replace) {
					if (!accepted.includes(sender)) {
						await push.setSenders([...accepted, sender]);
					}
				} else {
					await push.enable({
						senders: accepted?.includes(sender)
							? accepted
							: [...(accepted ?? []), sender],
						...(replace === undefined ? {} : {replaceOtherAccounts: replace}),
					});
				}
			} catch (failure) {
				// the client throws before its own action with no account or worker
				error = failure;
			} finally {
				own.set({busy: false, ...(error ? {error} : {})});
			}
			return accepts(get(store), sender);
		},

		refuse(sender) {
			return act(
				async () => {
					const accepted = acceptedNow();
					if (!accepted?.includes(sender)) return;
					const left = accepted.filter((other) => other !== sender);
					if (left.some((other) => senders.includes(other))) {
						await push.setSenders(left);
					} else {
						await push.disable();
					}
				},
				(of) => settleSenders(of, [sender]),
			);
		},

		list: () => push.list(),

		async remove(id) {
			await act(
				() => push.remove(id),
				(of) => settleSenders(of, [...hooks.keys()]),
			);
		},

		async removeAll() {
			// no place is left: every sender's hook, without reading the list
			await act(
				() => push.removeAll(),
				async (of) => {
					for (const hook of hooks.values()) await hook(of);
				},
			);
		},

		whenNoneAccepts(sender, hook) {
			hooks.set(sender, hook);
		},

		async signIn() {
			try {
				await options.signIn?.();
			} catch {
				// a cancel is not an error, and the connection flow shows a failure
			}
		},

		acknowledgeError() {
			push.acknowledgeError();
			own.update((state) => ({...state, error: undefined}));
		},
	};
}
