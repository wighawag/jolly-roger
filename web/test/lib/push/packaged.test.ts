// Push in a packaged app (#lib/push/packaged.js): the shell of pagurus in the
// place of the service worker, against the real push server, in process. The
// shell is a fake that keeps its contract: a tap waits for a listener, and a
// changed address is told again until a listener has succeeded.
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {get, writable, type Readable} from 'svelte/store';
import {generatePrivateKey, privateKeyToAccount} from 'viem/accounts';
import {createNodeServer} from '@push-notification/cli';
import {deriveKeySet} from 'delegated-identity';
import type {PushRegistration as ShellPush} from '@pagurus/client';
import {createPackagedPush, REMOVED_AFTER_MS} from '#lib/push/packaged.js';
import {
	acceptedMemory,
	createPushRegistration,
	type NotifiedAccount,
	type RegistrationState,
} from '#lib/push/registration.js';
import {createRecipientLabels} from '#lib/push/recipient-label.js';
import {createNotificationsService} from '#lib/core/notifications/index.js';

const APP = 'https://game.example';
const PUSH = 'https://push.example';
const SENDER = 'missiv';
const TOKEN = 'the-token-of-missiv';

type Click = Parameters<Parameters<ShellPush['onClick']>[0]>[0];
type Pushed = Parameters<Parameters<ShellPush['onPush']>[0]>[0];

let devices = 0;
function fakeShell(
	support: ShellPush['support'] = {when: 'closed'},
	platform = 'android',
) {
	let endpoint: string | undefined;
	let old: string | undefined;
	let permission: NotificationPermission = 'default';
	let tap: Click | undefined;
	const listeners = {
		click: new Set<(c: Click) => void>(),
		push: new Set<(p: Pushed) => void>(),
		change: new Set<Parameters<ShellPush['onChange']>[0]>(),
	};
	let telling = false;
	async function tellChange(plain = false) {
		if (telling || listeners.change.size === 0 || (!old && !plain)) return;
		telling = true;
		const told = old;
		try {
			for (const listener of [...listeners.change]) {
				await listener(
					told ? {oldSubscription: {endpoint: told} as never} : {},
				);
			}
			if (old === told) old = undefined;
		} catch {
			// told again: at the next start, return or listener
		} finally {
			telling = false;
		}
	}
	const subscription = () =>
		endpoint
			? {
					endpoint,
					toJSON: () => ({
						endpoint,
						expirationTime: null,
						keys: {p256dh: 'p256dh', auth: 'auth'},
					}),
				}
			: null;
	const push = {
		get support() {
			return support;
		},
		get permission() {
			return permission;
		},
		pushManager: {
			getSubscription: async () => subscription(),
			subscribe: async () => {
				permission = 'granted';
				endpoint = `https://push.invalid/phone-${++devices}`;
				return subscription();
			},
		},
		onClick(listener: (c: Click) => void) {
			listeners.click.add(listener);
			if (tap) listener(tap);
			tap = undefined;
			return () => listeners.click.delete(listener);
		},
		onPush(listener: (p: Pushed) => void) {
			listeners.push.add(listener);
			return () => listeners.push.delete(listener);
		},
		onChange(listener: Parameters<ShellPush['onChange']>[0]) {
			listeners.change.add(listener);
			void tellChange();
			return () => listeners.change.delete(listener);
		},
	} as unknown as ShellPush;
	return {
		shell: {platform, push: async () => push},
		tap(click: Click) {
			if (listeners.click.size === 0) tap = click;
			for (const listener of listeners.click) listener(click);
		},
		push(notification: Pushed['notification']) {
			for (const listener of listeners.push) listener({text: '', notification});
		},
		change() {
			old ??= endpoint;
			endpoint = `https://push.invalid/phone-${++devices}`;
			void tellChange();
		},
		/** the user comes back to the app */
		back: () => tellChange(),
		permission(to: NotificationPermission) {
			permission = to;
			void tellChange(true);
		},
		pending: () => old,
		endpoint: () => endpoint,
	};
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
			if (!predicate(state)) return;
			clearTimeout(timeout);
			queueMicrotask(() => unsubscribe?.());
			resolve(state);
		});
	});
}
const settled = (s: RegistrationState) =>
	s.status !== 'not-configured' && s.status !== 'loading' && !s.busy;

function someone() {
	const wallet = privateKeyToAccount(generatePrivateKey());
	return {
		wallet,
		account: {
			address: wallet.address,
			keySet: deriveKeySet(generatePrivateKey()),
		} as NonNullable<NotifiedAccount>,
	};
}

describe('push in a packaged app', () => {
	let server: Awaited<ReturnType<typeof createNodeServer>>;
	let sent: string[];
	let answer: number;
	let offline: boolean;
	let storage: Map<string, string>;

	beforeEach(async () => {
		sent = [];
		answer = 201;
		offline = false;
		storage = new Map();
		const digest = await crypto.subtle.digest(
			'SHA-256',
			new TextEncoder().encode(TOKEN),
		);
		server = await createNodeServer({
			db: ':memory:',
			env: {
				VAPID_PUBLIC_KEY: '',
				VAPID_PRIVATE_KEY: '',
				PUSH_TOKENS: `${SENDER}@${APP}:${Buffer.from(digest).toString('hex')}`,
			},
			getPushSender: () => async (subscription) => {
				sent.push(subscription.endpoint);
				return {ok: answer === 201, status: answer};
			},
		});
	});

	/** An app as `#lib` and `context/services.ts` compose it. */
	function app(
		fake: ReturnType<typeof fakeShell>,
		wallets: ReturnType<typeof someone>[],
		account: Readable<NotifiedAccount>,
	) {
		const inApp = createNotificationsService();
		const labels = createRecipientLabels(inApp, undefined);
		const navigateTo = vi.fn();
		const packaged = createPackagedPush(
			{
				navigateTo,
				show: labels.addPushed,
				currentHref: () => 'http://127.0.0.1:31234/?pagurus=android',
			},
			fake.shell,
		)!;
		const registration = createPushRegistration({
			config: {
				pushServer: `${PUSH}/api`,
				vapidPublicKey:
					'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
				domain: APP,
			},
			senders: ['triggers', SENDER],
			account,
			serviceWorker: packaged.worker,
			supported: packaged.supported,
			permission: packaged.permission,
			onlyWhileOpen: packaged.onlyWhileOpen,
			label: packaged.label,
			memory: acceptedMemory('push-accepted', () => ({
				getItem: (key) => storage.get(key) ?? null,
				setItem: (key, value) => void storage.set(key, value),
			})),
			packagedApp: 'linked',
			replaceOtherAccounts: true,
			signOwnership: (address, message) =>
				wallets
					.find((w) => w.wallet.address === address)!
					.wallet.signMessage({message}),
			fetch: ((input: string, init?: RequestInit) =>
				offline
					? Promise.reject(new TypeError('offline'))
					: server.request(input, init)) as typeof fetch,
		});
		return {packaged, registration, inApp, labels, navigateTo};
	}
	async function message(address: string) {
		const response = await server.request(`${PUSH}/api/push`, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				Authorization: `Bearer ${TOKEN}`,
			},
			body: JSON.stringify({
				address,
				domain: APP,
				message: {web_push: 8030, notification: {title: 't', navigate: '/'}},
			}),
		});
		return response.json();
	}

	it('is nothing on the website', () => {
		expect(
			createPackagedPush({navigateTo: () => {}, show: () => {}}),
		).toBeUndefined();
	});

	it('takes the shell as the worker: on, named, and pushed to', async () => {
		const alice = someone();
		const fake = fakeShell();
		const {registration} = app(fake, [alice], writable(alice.account));
		expect(await until(registration, settled)).toMatchObject({
			status: 'off',
			packaged: true,
		});
		expect(await registration.accept(SENDER)).toBe(true);
		expect(await registration.list()).toMatchObject([
			{label: 'The app on Android', senders: [SENDER], current: true},
		]);
		await message(alice.account.address);
		expect(sent).toEqual([fake.endpoint()]);
	});

	it('says so where the app has no push: built without the module, or another system', async () => {
		for (const [reason, platform] of [
			['not-in-this-app', 'android'],
			['not-on-this-platform', 'ios'],
			['no-push-service', 'android'],
		] as const) {
			for (const account of [someone().account, undefined]) {
				const {registration} = app(
					fakeShell({when: 'none', reason}, platform),
					[],
					writable(account),
				);
				expect(
					await until(registration, (s) => s.status === 'unsupported'),
				).toMatchObject({hint: 'website', packaged: true});
			}
		}
	});

	it('says when messages only come while the app is open', async () => {
		const alice = someone();
		const {registration} = app(
			fakeShell({when: 'running'}, 'linux'),
			[alice],
			writable(alice.account),
		);
		expect(await until(registration, settled)).toMatchObject({
			status: 'off',
			onlyWhileOpen: true,
		});
	});

	it('a tap is a click, the one that opened the app too', async () => {
		const fake = fakeShell();
		const data = {missiv: {type: 'message'}};
		fake.tap({url: 'http://127.0.0.1:31234/', data});
		const {packaged, navigateTo} = app(fake, [], writable(undefined));
		await until(packaged.clicks, (click) => !!click);
		expect(get(packaged.clicks)).toMatchObject({id: 1, data});
		fake.tap({url: 'http://127.0.0.1:31234/room/7', data});
		expect(navigateTo).toHaveBeenLastCalledWith(
			'http://127.0.0.1:31234/room/7',
		);
		expect(get(packaged.clicks)).toMatchObject({id: 2, data});
	});

	it('a message with the app in front is a card, said for whom, and tapped like the notification', async () => {
		const fake = fakeShell();
		const alice = '0x1111111111111111111111111111111111111111';
		const {packaged, inApp, labels} = app(fake, [], writable(undefined));
		await until(packaged.worker, (worker) => !!worker);
		labels.follow(writable('0x2222222222222222222222222222222222222222'));
		const data = {account: alice};
		fake.push({title: 'Hi', body: 'you', url: 'http://127.0.0.1:31234/', data});
		const [card] = get(inApp);
		expect(card.title).toBe('Hi');
		expect(card.body).toMatch(/^For another account \(0x1111.*\): you$/);
		inApp.onAction(card.id);
		expect(get(packaged.clicks)).toMatchObject({data});
		// one that leads nowhere has nothing to press
		fake.push({title: 'Bye'});
		expect(get(inApp)).toMatchObject([{title: 'Bye'}]);
		expect(get(inApp)[0].action).toBeUndefined();
	});

	describe('a changed address', () => {
		async function on() {
			const alice = someone();
			const bob = someone();
			const account = writable<NotifiedAccount>(alice.account);
			const fake = fakeShell();
			const composed = app(fake, [alice, bob], account);
			await until(composed.registration, settled);
			await composed.registration.accept(SENDER);
			return {alice, bob, account, fake, ...composed};
		}

		it('is registered again, with no view open', async () => {
			const {alice, fake, packaged, registration} = await on();
			packaged.follow(registration);
			fake.change();
			await vi.waitFor(() => expect(fake.pending()).toBeUndefined());
			expect(await registration.list()).toMatchObject([
				{senders: [SENDER], current: true},
			]);
			await message(alice.account.address);
			expect(sent).toEqual([fake.endpoint()]);
		});

		it('also when the server has forgotten the old one (410), and not when it was turned off here', async () => {
			const {alice, fake, packaged, registration} = await on();
			answer = 410;
			// (in its first minute the server takes a 410 for a passing one)
			vi.useFakeTimers({now: Date.now() + 120_000, toFake: ['Date']});
			await message(alice.account.address);
			vi.useRealTimers();
			expect(await registration.list()).toEqual([]);
			packaged.follow(registration);
			fake.change();
			await vi.waitFor(() => expect(fake.pending()).toBeUndefined());
			expect(await registration.list()).toMatchObject([{senders: [SENDER]}]);

			await until(registration, (s) => s.status === 'on' && !s.busy);
			await registration.refuse(SENDER);
			fake.change();
			await vi.waitFor(() => expect(fake.pending()).toBeUndefined());
			expect(await registration.list()).toEqual([]);
		});

		it('waits: for a network', async () => {
			const {fake, packaged, registration} = await on();
			packaged.follow(registration);
			offline = true;
			fake.change();
			await new Promise((r) => setTimeout(r, 50));
			expect(fake.pending()).toBeDefined();
			offline = false;
			await fake.back();
			expect(fake.pending()).toBeUndefined();
			expect(await registration.list()).toMatchObject([{current: true}]);
		});

		it('waits: for a network, and does not miss it while it is still trying', async () => {
			const page = new EventTarget();
			vi.stubGlobal('window', page);
			const {fake, packaged, registration} = await on();
			const undo = packaged.follow(registration);
			offline = true;
			fake.change();
			page.dispatchEvent(new Event('online')); // while the renewal is under way
			offline = false;
			await vi.waitFor(() => expect(fake.pending()).toBeUndefined());
			offline = true;
			fake.change();
			await new Promise((r) => setTimeout(r, 50));
			expect(fake.pending()).toBeDefined();
			offline = false;
			undo();
			page.dispatchEvent(new Event('online'));
			await new Promise((r) => setTimeout(r, 50));
			expect(fake.pending(), 'nobody listens any more').toBeDefined();
			vi.unstubAllGlobals();
		});

		it('turns nobody on: an account signed in after another one, with no step between', async () => {
			const {alice, bob, account, fake, packaged, registration} = await on();
			packaged.follow(registration);
			await until(registration, (s) => s.status === 'on' && !s.busy);
			account.set(bob.account);
			await until(registration, (s) => settled(s) && s.status !== 'on');
			expect(JSON.parse(storage.get('push-accepted')!)).toEqual({
				[alice.account.address.toLowerCase()]: [SENDER],
			});
			fake.change();
			await new Promise((r) => setTimeout(r, 100));
			expect((await message(bob.account.address)).delivered).toBe(0);
			account.set(alice.account);
			await vi.waitFor(() => expect(fake.pending()).toBeUndefined());
			expect((await message(alice.account.address)).delivered).toBe(1);
		});

		it('removed from another device stays off, once the app has seen it for a while', async () => {
			for (const [changesFirst, stays] of [
				[false, 0],
				// it cannot know yet whether the push service ended the old one
				[true, 1],
			] as const) {
				const {alice, fake, packaged, registration} = await on();
				packaged.follow(registration);
				await until(registration, (s) => s.status === 'on' && !s.busy);
				const elsewhere = app(
					fakeShell(),
					[alice],
					writable(alice.account),
				).registration;
				await until(elsewhere, settled);
				const [place] = await elsewhere.list();
				await elsewhere.remove(place.id);
				vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'Date']});
				try {
					registration.refresh();
					await vi.waitFor(async () => {
						await vi.advanceTimersByTimeAsync(1);
						expect(get(registration).status).toBe('unregistered');
					});
					await vi.advanceTimersByTimeAsync(
						changesFirst ? REMOVED_AFTER_MS / 2 : REMOVED_AFTER_MS + 1,
					);
				} finally {
					vi.useRealTimers();
				}
				fake.change();
				await vi.waitFor(() => expect(fake.pending()).toBeUndefined());
				expect(await registration.list()).toHaveLength(stays);
			}
		});

		it('turned off here stays off, whatever the server answered', async () => {
			const {fake, packaged, registration} = await on();
			packaged.follow(registration);
			const refusing = registration.refuse(SENDER);
			offline = true; // the server is never told, or its answer is lost
			await refusing;
			offline = false;
			fake.change();
			await vi.waitFor(() => expect(fake.pending()).toBeUndefined());
			expect(await registration.list()).toEqual([]);
		});

		it('waits: for the account it is for to sign in', async () => {
			const {alice, bob, account, fake, packaged, registration} = await on();
			packaged.follow(registration);
			account.set(undefined);
			fake.change();
			await new Promise((r) => setTimeout(r, 50));
			expect(fake.pending()).toBeDefined();
			account.set(bob.account);
			await new Promise((r) => setTimeout(r, 100));
			expect(fake.pending()).toBeDefined();
			expect((await message(bob.account.address)).delivered).toBe(0);
			account.set(alice.account);
			await vi.waitFor(() => expect(fake.pending()).toBeUndefined());
			sent.length = 0;
			await message(alice.account.address);
			expect(sent).toEqual([fake.endpoint()]);
		});

		it('is no longer of the account another one took the place of', async () => {
			const {alice, bob, account, fake, packaged, registration} = await on();
			packaged.follow(registration);
			account.set(bob.account);
			await until(registration, (s) => settled(s) && s.status !== 'on');
			await registration.accept(SENDER);
			fake.change();
			await vi.waitFor(() => expect(fake.pending()).toBeUndefined());
			expect((await message(alice.account.address)).delivered).toBe(0);
			expect((await message(bob.account.address)).delivered).toBe(1);
		});
	});

	it('the permission taken away in the settings is seen at once', async () => {
		const alice = someone();
		const fake = fakeShell();
		const {packaged, registration} = app(
			fake,
			[alice],
			writable(alice.account),
		);
		packaged.follow(registration);
		await until(registration, settled);
		fake.permission('denied');
		expect(
			await until(registration, (s) => s.status === 'denied'),
		).toMatchObject({packaged: true});
	});
});
