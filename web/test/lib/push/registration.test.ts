// One subscription, several senders (demo-fixes DF19c): the registration store
// of #lib/push, its switches and the greetings toggle built on it, against the
// real push server (0.5, senders named by their tokens) and the trigger service,
// in process. The browser's PushManager is a fake.
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {get, writable, type Readable} from 'svelte/store';
import {generatePrivateKey, privateKeyToAccount} from 'viem/accounts';
import {createNodeServer} from '@push-notification/cli';
import {
	canonicalFeed,
	createTriggerService,
	delegatedIdentityVerifier,
	openDatabase,
	pushAction,
	type TriggerService,
} from '@etherfold/platform-nodejs-triggers';
import {
	createPushRegistration,
	MAX_PLACES,
	PlacesFullError,
	type NotifiedAccount,
	type PushRegistration,
	type RegistrationState,
} from '#lib/push/registration.js';
import {createNotificationSwitch} from '#lib/push/switch.js';
import {createNotifiedPlaces, seenAgo} from '#lib/push/places.js';
import {
	createNotifications,
	TRIGGERS_SENDER,
	type NotificationsConfig,
	type NotificationsState,
} from '#lib/push/notifications.js';
import {
	greetingTriggers,
	NEW_GREETING,
} from '#lib/onchain/notifier/greetings.js';
import {deriveKeySet} from 'delegated-identity';

const APP = 'https://greetings.example';
const PUSH = 'https://push.example';
const NOTIFIER = 'https://notifier.example';
const TRIGGERS_TOKEN = 'the-trigger-service-token';
const OTHER_TOKEN = 'the-other-service-token';
const OTHER = 'missiv';
const REGISTRY = '0x0000000000000000000000000000000000000001';

const config: NotificationsConfig = {
	pushServer: `${PUSH}/api`,
	vapidPublicKey:
		'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
	notifier: NOTIFIER,
	domain: APP,
};

async function sha256Hex(text: string) {
	const digest = await crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(text),
	);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

let browsers = 0;
function fakeBrowser() {
	let subscription: {endpoint: string; toJSON(): unknown} | null = null;
	const registration = {
		pushManager: {
			getSubscription: async () => subscription,
			subscribe: vi.fn(async () => {
				const endpoint = `https://push.invalid/browser-${++browsers}`;
				subscription = {
					endpoint,
					toJSON: () => ({
						endpoint,
						expirationTime: null,
						keys: {p256dh: 'p256dh', auth: 'auth'},
					}),
				};
				return subscription;
			}),
		},
	};
	return registration as unknown as ServiceWorkerRegistration;
}

function until<T>(
	store: Readable<T>,
	predicate: (state: T) => boolean,
): Promise<T> {
	return new Promise((resolve, reject) => {
		let unsubscribe: (() => void) | undefined;
		const timeout = setTimeout(() => {
			unsubscribe?.();
			reject(new Error(`timed out at ${JSON.stringify(get(store))}`));
		}, 3000);
		unsubscribe = store.subscribe((state) => {
			if (predicate(state)) {
				clearTimeout(timeout);
				queueMicrotask(() => unsubscribe?.());
				resolve(state);
			}
		});
	});
}
const settled = (state: RegistrationState | NotificationsState) =>
	state.status !== 'not-configured' &&
	state.status !== 'loading' &&
	!state.busy &&
	(!('trigger' in state) || state.trigger !== 'checking');

describe('one subscription, several senders', () => {
	let push: Awaited<ReturnType<typeof createNodeServer>>;
	let triggers: TriggerService;

	beforeEach(async () => {
		push = await createNodeServer({
			db: ':memory:',
			env: {
				VAPID_PUBLIC_KEY: '',
				VAPID_PRIVATE_KEY: '',
				// each service's token names it: a push reaches the subscriptions
				// accepting its sender
				PUSH_TOKENS: [
					`${TRIGGERS_SENDER}@${APP}:${await sha256Hex(TRIGGERS_TOKEN)}`,
					`${OTHER}@${APP}:${await sha256Hex(OTHER_TOKEN)}`,
				].join(','),
			},
			getPushSender: () => async () => ({ok: true, status: 201}),
		});
		triggers = createTriggerService({
			db: openDatabase(':memory:').db,
			app: 'greetings',
			chainId: '31337',
			feed: canonicalFeed({
				url: 'http://etherfold.invalid',
				indexer: 'greetings',
			}),
			gate: async () => 0,
			definitions: greetingTriggers(REGISTRY),
			actions: {
				push: pushAction({
					url: `${PUSH}/api`,
					domain: APP,
					token: TRIGGERS_TOKEN,
				}),
			},
			verifier: delegatedIdentityVerifier({
				serverOrigin: NOTIFIER,
				domain: APP,
			}),
		});
		await triggers.setup();
	});

	const network = ((input: string | URL | Request, init?: RequestInit) => {
		const url = String(input instanceof Request ? input.url : input);
		if (url.startsWith(PUSH)) return push.request(url, init);
		if (url.startsWith(NOTIFIER)) return triggers.api!.request(url, init);
		throw new Error(`no such host: ${url}`);
	}) as typeof fetch;

	function newAccount() {
		const wallet = privateKeyToAccount(generatePrivateKey());
		const account: NonNullable<NotifiedAccount> = {
			address: wallet.address,
			keySet: deriveKeySet(generatePrivateKey()),
		};
		const signOwnership = vi.fn(async (_address: string, message: string) =>
			wallet.signMessage({message}),
		);
		return {wallet, account, signOwnership};
	}

	function registrationFor(
		of: ReturnType<typeof newAccount>,
		browser = fakeBrowser(),
		senders: string[] = [TRIGGERS_SENDER, OTHER],
	) {
		return createPushRegistration({
			config,
			senders,
			account: writable(of.account),
			serviceWorker: writable(browser),
			signOwnership: of.signOwnership,
			fetch: network,
			permission: () => 'granted',
			supported: () => true,
			replaceOtherAccounts: true,
		});
	}

	/** How many of the account's subscriptions accept the token's sender. */
	async function reached(address: string, token: string) {
		const response = await push.request(
			`${PUSH}/api/registered/${address}/${encodeURIComponent(APP)}`,
			{headers: {authorization: `Bearer ${token}`}},
		);
		return ((await response.json()) as {count: number}).count;
	}
	const activeTriggers = async (address: string) =>
		(await triggers.registry.list(address.toLowerCase())).filter(
			(s) => s.status === 'active',
		);

	async function on(registration: PushRegistration, sender: string) {
		await until(registration, settled);
		expect(await registration.accept(sender)).toBe(true);
		return until(registration, settled);
	}

	it('accepts a second sender on the same subscription, without a new one', async () => {
		const of = newAccount();
		const registration = registrationFor(of);
		expect(await on(registration, TRIGGERS_SENDER)).toMatchObject({
			status: 'on',
			accepted: [TRIGGERS_SENDER],
		});
		expect(await reached(of.wallet.address, OTHER_TOKEN)).toBe(0);

		expect(await on(registration, OTHER)).toMatchObject({
			status: 'on',
			accepted: [TRIGGERS_SENDER, OTHER],
		});
		expect(await reached(of.wallet.address, TRIGGERS_TOKEN)).toBe(1);
		expect(await reached(of.wallet.address, OTHER_TOKEN)).toBe(1);
		expect(await registration.list()).toHaveLength(1);
	});

	it('refusing one sender keeps the others, and the last one removes the subscription', async () => {
		const of = newAccount();
		const registration = registrationFor(of);
		await on(registration, TRIGGERS_SENDER);
		await on(registration, OTHER);

		expect(await registration.refuse(TRIGGERS_SENDER)).toBe(true);
		expect(await until(registration, settled)).toMatchObject({
			status: 'on',
			accepted: [OTHER],
		});
		expect(await reached(of.wallet.address, TRIGGERS_TOKEN)).toBe(0);
		expect(await reached(of.wallet.address, OTHER_TOKEN)).toBe(1);

		expect(await registration.refuse(OTHER)).toBe(true);
		expect(await until(registration, settled)).toMatchObject({
			status: 'unregistered',
		});
		expect(await registration.list()).toEqual([]);
	});

	it('refusing a sender on a subscription that accepts every one writes the rest', async () => {
		const of = newAccount();
		const browser = fakeBrowser();
		const client = await import('@push-notification/client');
		const raw = client.createPushNotifications({
			serverEndpoint: config.pushServer,
			vapidPublicKey: config.vapidPublicKey,
			domain: APP,
			account: writable(of.account),
			serviceWorker: writable(browser),
			signOwnership: of.signOwnership,
			fetch: network,
			permission: () => 'granted',
			supported: () => true,
		});
		const stop = raw.subscribe(() => {});
		await until(raw, (s) => s.status === 'off');
		await raw.enable(); // no senders: every sender
		stop();

		const registration = registrationFor(of, browser);
		expect(await until(registration, settled)).toMatchObject({
			status: 'on',
			accepted: [TRIGGERS_SENDER, OTHER],
		});
		await registration.refuse(TRIGGERS_SENDER);
		expect(await until(registration, settled)).toMatchObject({
			status: 'on',
			accepted: [OTHER],
		});
		expect(await reached(of.wallet.address, TRIGGERS_TOKEN)).toBe(0);
		expect(await reached(of.wallet.address, OTHER_TOKEN)).toBe(1);
	});

	it('calls a sender’s hook only once no subscription of the account accepts it', async () => {
		const of = newAccount();
		const here = registrationFor(of);
		const there = createPushRegistration({
			config,
			senders: [TRIGGERS_SENDER, OTHER],
			account: writable(of.account),
			serviceWorker: writable(fakeBrowser()),
			signOwnership: of.signOwnership,
			fetch: network,
			permission: () => 'granted',
			supported: () => true,
			// two places of ONE account: both kept
			replaceOtherAccounts: false,
		});
		const hook = vi.fn(async () => {});
		here.whenNoneAccepts(TRIGGERS_SENDER, hook);
		await on(here, TRIGGERS_SENDER);
		await on(there, TRIGGERS_SENDER);

		await here.refuse(TRIGGERS_SENDER);
		await until(here, settled);
		expect(hook).not.toHaveBeenCalled();

		// the menu's Remove of the other place, the last that took the sender
		const [other] = (await here.list()).filter((place) => !place.current);
		await here.remove(other.id);
		expect(hook).toHaveBeenCalledTimes(1);
		expect(hook).toHaveBeenCalledWith(of.account);
		expect(await here.list()).toEqual([]);
	});

	it('a packaged app has the greetings and the list once the trigger service answers it, and not before', async () => {
		for (const [packagedApp, triggersInApp, here] of [
			['linked', true, true],
			['linked', false, false],
			// known to nobody by an address of its own
			['alone', true, false],
		] as const) {
			const of = newAccount();
			const registration = createPushRegistration({
				config,
				senders: [TRIGGERS_SENDER, OTHER],
				account: writable(of.account),
				serviceWorker: writable(fakeBrowser()),
				signOwnership: of.signOwnership,
				fetch: network,
				permission: () => 'granted',
				supported: () => true,
				packagedApp,
				triggersInApp,
			});
			const greetings = createNotifications({
				config,
				kind: NEW_GREETING,
				registration,
				account: registration.account,
				signOwnership: of.signOwnership,
				fetch: network,
			});
			await until(greetings, settled);
			await greetings.enable();
			expect(await until(greetings, settled)).toMatchObject(
				here
					? {status: 'on', trigger: 'on', packaged: true}
					: {status: 'unsupported', packaged: true},
			);
			expect(await activeTriggers(of.wallet.address)).toHaveLength(
				here ? 1 : 0,
			);
			expect(get(createNotifiedPlaces(registration)).available).toBe(here);
			// what else it is notified of does not wait for that
			expect(await registration.accept(OTHER)).toBe(true);
		}
	});

	it('Stop all removes every place of the account, and calls the hooks', async () => {
		const of = newAccount();
		const here = registrationFor(of);
		const hook = vi.fn(async () => {});
		here.whenNoneAccepts(OTHER, hook);
		await on(here, OTHER);
		const there = registrationFor(of);
		await on(there, TRIGGERS_SENDER);
		expect(await here.list()).toHaveLength(2);

		await here.removeAll();
		expect(await here.list()).toEqual([]);
		expect(hook).toHaveBeenCalledTimes(1);
		expect(await until(here, settled)).toMatchObject({status: 'unregistered'});
	});

	it('says where to remove one when the account has the most places it may have', async () => {
		const of = newAccount();
		for (let i = 0; i < MAX_PLACES; i++) {
			await on(registrationFor(of), OTHER);
		}
		const registration = registrationFor(of);
		await until(registration, settled);
		expect(await registration.accept(OTHER)).toBe(false);
		const state = await until(registration, settled);
		expect(state.status !== 'not-configured' && state.error).toBeInstanceOf(
			PlacesFullError,
		);
		expect(String(state.status !== 'not-configured' && state.error)).toContain(
			'Where you are notified',
		);
	});

	it('is not left busy by a failed action, and says why', async () => {
		const of = newAccount();
		let refuseRegister = false;
		const failing = ((input: string | URL | Request, init?: RequestInit) =>
			refuseRegister && /\/api\/register$/.test(String(input))
				? Promise.resolve(new Response('down', {status: 503}))
				: network(input, init)) as typeof fetch;
		const registration = createPushRegistration({
			config,
			senders: [TRIGGERS_SENDER, OTHER],
			account: writable(of.account),
			serviceWorker: writable(fakeBrowser()),
			signOwnership: of.signOwnership,
			fetch: failing,
			permission: () => 'granted',
			supported: () => true,
		});
		await on(registration, TRIGGERS_SENDER);
		await on(registration, OTHER);

		refuseRegister = true;
		expect(await registration.refuse(TRIGGERS_SENDER)).toBe(false);
		const state = await until(registration, (s) => s.status !== 'loading');
		expect(state).toMatchObject({status: 'on', busy: false});
		expect(state.status !== 'not-configured' && state.error).toBeTruthy();
		registration.acknowledgeError();
		const after = get(registration);
		expect(after).toMatchObject({busy: false});
		expect(after.status !== 'not-configured' && after.error).toBeFalsy();
	});

	it('resolves an accept with no worker, not busy, rather than rejecting', async () => {
		const of = newAccount();
		const registration = createPushRegistration({
			config,
			senders: [OTHER],
			account: writable(of.account),
			serviceWorker: writable(undefined),
			signOwnership: of.signOwnership,
			fetch: network,
			permission: () => 'granted',
			supported: () => true,
		});
		const stop = registration.subscribe(() => {});
		await expect(registration.accept(OTHER)).resolves.toBe(false);
		const state = get(registration);
		// still waiting for the worker: what the line shows, with nothing to press
		expect(state).toMatchObject({status: 'loading', busy: false});
		stop();
	});

	describe('a switch', () => {
		it('is off while the subscription takes other senders only, on once it takes its own', async () => {
			const of = newAccount();
			const registration = registrationFor(of);
			const missiv = createNotificationSwitch(registration, OTHER);
			await on(registration, TRIGGERS_SENDER);
			expect(await until(missiv, (s) => s.status === 'off')).toMatchObject({
				status: 'off',
			});
			await missiv.enable();
			expect(await until(missiv, (s) => s.status === 'on')).toMatchObject({
				status: 'on',
			});
			await missiv.disable();
			expect(await until(missiv, (s) => s.status === 'off')).toMatchObject({
				status: 'off',
			});
			expect(get(registration)).toMatchObject({
				status: 'on',
				accepted: [TRIGGERS_SENDER],
			});
		});
	});

	describe('the greetings toggle on a shared registration', () => {
		function greetings(
			registration: PushRegistration,
			of: ReturnType<typeof newAccount>,
		) {
			return createNotifications({
				config,
				kind: NEW_GREETING,
				registration,
				account: writable(of.account),
				signOwnership: of.signOwnership,
				fetch: network,
			});
		}

		it('Stop keeps the other sender here, and cancels the trigger no place takes any more', async () => {
			const of = newAccount();
			const registration = registrationFor(of);
			const toggle = greetings(registration, of);
			const messages = createNotificationSwitch(registration, OTHER);
			await until(toggle, settled);
			await toggle.enable();
			await messages.enable();
			expect(await until(toggle, settled)).toMatchObject({
				status: 'on',
				trigger: 'on',
			});
			expect(await activeTriggers(of.wallet.address)).toHaveLength(1);

			await toggle.disable();
			expect(await until(toggle, settled)).toMatchObject({
				status: 'off',
				trigger: 'off',
			});
			expect(get(messages).status).toBe('on');
			expect(await reached(of.wallet.address, OTHER_TOKEN)).toBe(1);
			expect(await reached(of.wallet.address, TRIGGERS_TOKEN)).toBe(0);
			expect(await activeTriggers(of.wallet.address)).toEqual([]);
		});

		it('Stop all cancels the trigger, without reading the list', async () => {
			const of = newAccount();
			const registration = registrationFor(of);
			const toggle = greetings(registration, of);
			await until(toggle, settled);
			await toggle.enable();
			await until(toggle, (s) => settled(s) && s.status === 'on');
			await on(registrationFor(of), TRIGGERS_SENDER);
			expect(await activeTriggers(of.wallet.address)).toHaveLength(1);

			await registration.removeAll();
			expect(await until(toggle, settled)).toMatchObject({trigger: 'off'});
			expect(await activeTriggers(of.wallet.address)).toEqual([]);
			expect(await registration.list()).toEqual([]);
		});

		it('renews the trigger on load only where this subscription takes the greetings', async () => {
			const of = newAccount();
			const signed = {
				...of.account,
				ownershipSignature: await of.wallet.signMessage({
					message: (
						await import('delegated-identity')
					).originPublicKeyPublicationMessage(APP, of.account.keySet),
				}),
			};
			const posts: string[] = [];
			const watching = ((input: string | URL | Request, init?: RequestInit) => {
				posts.push(String(input));
				return network(input, init);
			}) as typeof fetch;
			const browser = fakeBrowser();
			const make = () =>
				createPushRegistration({
					config,
					senders: [TRIGGERS_SENDER, OTHER],
					account: writable<NotifiedAccount>(signed),
					serviceWorker: writable(browser),
					signOwnership: of.signOwnership,
					fetch: watching,
					permission: () => 'granted',
					supported: () => true,
				});
			// this subscription takes direct messages only
			await on(make(), OTHER);

			posts.length = 0;
			const reloaded = make();
			const toggle = createNotifications({
				config,
				kind: NEW_GREETING,
				registration: reloaded,
				account: writable<NotifiedAccount>(signed),
				signOwnership: of.signOwnership,
				fetch: watching,
			});
			expect(await until(toggle, settled)).toMatchObject({
				status: 'off',
				trigger: 'unknown',
			});
			await new Promise((resolve) => setTimeout(resolve, 20));
			expect(posts.filter((url) => url.startsWith(NOTIFIER))).toEqual([]);
			expect(await activeTriggers(of.wallet.address)).toEqual([]);
		});

		it('Stop here keeps the trigger while another place takes the greetings', async () => {
			const of = newAccount();
			const elsewhere = createPushRegistration({
				config,
				senders: [TRIGGERS_SENDER, OTHER],
				account: writable(of.account),
				serviceWorker: writable(fakeBrowser()),
				signOwnership: of.signOwnership,
				fetch: network,
				permission: () => 'granted',
				supported: () => true,
			});
			await on(elsewhere, TRIGGERS_SENDER);

			const registration = createPushRegistration({
				config,
				senders: [TRIGGERS_SENDER, OTHER],
				account: writable(of.account),
				serviceWorker: writable(fakeBrowser()),
				signOwnership: of.signOwnership,
				fetch: network,
				permission: () => 'granted',
				supported: () => true,
			});
			const toggle = greetings(registration, of);
			await until(toggle, settled);
			await toggle.enable();
			await until(toggle, (s) => settled(s) && s.status === 'on');

			await toggle.disable();
			expect(await until(toggle, settled)).toMatchObject({
				status: 'unregistered',
			});
			expect(await activeTriggers(of.wallet.address)).toHaveLength(1);
			expect(await reached(of.wallet.address, TRIGGERS_TOKEN)).toBe(1);

			// the menu's Remove of the last place that takes them: the trigger goes
			const [last] = await registration.list();
			await registration.remove(last.id);
			expect(await activeTriggers(of.wallet.address)).toEqual([]);
		});
	});

	describe("the menu's list, Where you are notified", () => {
		it('is read on opening: each place, this one marked; Remove and Stop all read it again', async () => {
			const of = newAccount();
			const registration = registrationFor(of);
			const places = createNotifiedPlaces(registration);
			await on(registration, OTHER);
			await on(registrationFor(of), TRIGGERS_SENDER);
			expect(await until(places, (s) => s.available)).toMatchObject({
				step: 'closed',
				places: [],
			});

			await places.open();
			const listed = get(places);
			expect(listed.step).toBe('listed');
			expect(listed.places).toHaveLength(2);
			expect(listed.places.filter((place) => place.current)).toHaveLength(1);
			const mine = listed.places.find((place) => place.current)!;
			expect(mine.senders).toEqual([OTHER]);
			expect(typeof mine.lastSeen).toBe('number');

			const other = listed.places.find((place) => !place.current)!;
			await places.remove(other.id);
			expect(get(places)).toMatchObject({step: 'listed', busy: false});
			expect(get(places).places.map((place) => place.id)).toEqual([mine.id]);

			await places.stopAll();
			expect(get(places)).toMatchObject({
				step: 'listed',
				places: [],
				busy: false,
			});
			expect(await until(registration, settled)).toMatchObject({
				status: 'unregistered',
			});
		});

		it('has nothing to list with no account, or notifications not configured', async () => {
			const of = newAccount();
			const none = createNotifiedPlaces(
				createPushRegistration({
					config,
					senders: [OTHER],
					account: writable<NotifiedAccount>(undefined),
					serviceWorker: writable(fakeBrowser()),
					signOwnership: of.signOwnership,
					fetch: network,
					supported: () => true,
				}),
			);
			expect(get(none)).toMatchObject({available: false, step: 'closed'});
			// a packaged app shows none: the website manages them
			const packaged = createNotifiedPlaces(
				createPushRegistration({
					config,
					senders: [OTHER],
					account: writable(of.account),
					serviceWorker: writable(undefined),
					signOwnership: of.signOwnership,
					fetch: network,
					packagedApp: 'linked',
				}),
			);
			expect(get(packaged)).toMatchObject({available: false});
			const unconfigured = createNotifiedPlaces(
				createPushRegistration({
					config: undefined,
					senders: [OTHER],
					account: writable(of.account),
					serviceWorker: writable(undefined),
					signOwnership: of.signOwnership,
				}),
			);
			expect(get(unconfigured)).toMatchObject({available: false});
			await unconfigured.open();
			expect(of.signOwnership).not.toHaveBeenCalled();
		});
	});
});

describe('seenAgo', () => {
	const now = 1_000_000_000_000;
	it('says when a place was last seen, in the largest whole unit', () => {
		expect(seenAgo(now - 20_000, now)).toBe('seen just now');
		expect(seenAgo(now - 60_000, now)).toBe('seen 1 minute ago');
		expect(seenAgo(now - 59 * 60_000, now)).toBe('seen 59 minutes ago');
		expect(seenAgo(now - 3 * 3_600_000, now)).toBe('seen 3 hours ago');
		expect(seenAgo(now - 49 * 3_600_000, now)).toBe('seen 2 days ago');
	});
});
