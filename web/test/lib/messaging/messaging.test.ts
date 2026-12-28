// The messaging store against missiv's own server, in process: the `missiv`
// package's Node.js platform (`createNodeServer` on in-memory libSQL), reached
// through its app's `request`, so no port. The accounts are real: a wallet that
// signs the publication message of its key set in the app, as connect does.
// The live inbox polls here (its socket needs a port); the socket and the room
// are missiv's own stores and are exercised by the e2e.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {get, writable, type Readable} from 'svelte/store';
import {generatePrivateKey, privateKeyToAccount} from 'viem/accounts';
import {createNodeServer} from 'missiv';
import {splitPushHandoff} from '#lib/core/service-worker/push-handoff.js';
import {conversationFromNotification} from '#lib/messaging/panel.js';
import {createNodeServer as createPushServer} from '@push-notification/cli';
import {
	type Account,
	type ConversationList,
	type ConversationState,
} from '@missiv/client';
import {
	deriveKeySet,
	originPublicKeyPublicationMessage,
	REQUEST_SIGNATURE_HEADER,
	signRequest,
} from 'delegated-identity';
import {
	createMessaging,
	roomURL,
	type MessagingConfig,
	type MessagingState,
} from '#lib/messaging/messaging.js';

const APP = 'https://greetings.example';
const MISSIV = 'https://missiv.example';
const PUSH = 'https://push.example';

const config: MessagingConfig = {
	endpoint: MISSIV,
	domain: 'greetings.example',
	appOrigin: APP,
	namespace: 'demo',
};

function until<T>(
	store: Readable<T>,
	predicate: (state: T) => boolean,
	timeoutMs = 3000,
): Promise<T> {
	return new Promise((resolve, reject) => {
		let unsubscribe: (() => void) | undefined;
		let done = false;
		const timeout = setTimeout(() => {
			done = true;
			unsubscribe?.();
			reject(new Error(`timed out at ${JSON.stringify(get(store))}`));
		}, timeoutMs);
		unsubscribe = store.subscribe((state) => {
			if (!done && predicate(state)) {
				done = true;
				clearTimeout(timeout);
				queueMicrotask(() => unsubscribe?.());
				resolve(state);
			}
		});
		if (done) unsubscribe();
	});
}
const hold = (store: Readable<unknown>) => store.subscribe(() => {});

async function sha256Hex(text: string) {
	const digest = await crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(text),
	);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

describe('createMessaging, not configured', () => {
	it('says so, and has no services', () => {
		const messaging = createMessaging({
			config: undefined,
			account: writable(undefined),
			signOwnership: vi.fn(),
		});
		expect(get(messaging)).toEqual({status: 'not-configured'});
		expect(messaging.services).toBeUndefined();
	});

	it('says what is missing in a packaged app that has no website', () => {
		const messaging = createMessaging({
			config: 'no-website',
			account: writable(undefined),
			signOwnership: vi.fn(),
		});
		expect(get(messaging)).toEqual({
			status: 'not-configured',
			reason: 'no-website',
		});
		expect(messaging.services).toBeUndefined();
	});

	it('is loading off the browser, for the page the browser then renders', () => {
		const messaging = createMessaging({
			config: 'off-browser',
			account: writable(undefined),
			signOwnership: vi.fn(),
		});
		expect(get(messaging)).toEqual({status: 'loading'});
		expect(messaging.services).toBeUndefined();
	});
});

describe('roomURL', () => {
	it("is the domain's room on missiv's socket", () => {
		expect(
			roomURL({endpoint: 'http://127.0.0.1:34007', domain: 'localhost:5173'}),
		).toBe('ws://127.0.0.1:34007/api/public/room/@localhost:5173/ws');
		expect(
			roomURL({endpoint: 'https://missiv.example', domain: 'a.example'}),
		).toBe('wss://missiv.example/api/public/room/@a.example/ws');
	});
});

describe('createMessaging, against missiv in process', () => {
	let missiv: Awaited<ReturnType<typeof createNodeServer>>;
	let pushes: {url: string; headers: Headers; body: any}[];

	let pushServer: Awaited<ReturnType<typeof createPushServer>>;
	let delivered: {endpoint: string; payload: any}[];

	beforeEach(async () => {
		pushes = [];
		delivered = [];
		missiv = await createNodeServer({
			db: ':memory:',
			env: {
				SESSION_SECRET: 'a test secret, long enough for its HMAC',
				PUSH_SERVER_URL: PUSH,
				PUSH_TOKENS: 'greetings.example=missiv-token',
			},
		});
		// push-notification-server as the notifier configures it: the trigger
		// service's token and missiv's, both for this app
		pushServer = await createPushServer({
			db: ':memory:',
			env: {
				VAPID_PUBLIC_KEY: '',
				VAPID_PRIVATE_KEY: '',
				PUSH_TOKENS: `${APP}:${await sha256Hex('trigger-token')},${APP}:${await sha256Hex('missiv-token')}`,
			},
			getPushSender: () => async (subscription, payload) => {
				delivered.push({
					endpoint: subscription.endpoint,
					payload: JSON.parse(String(payload)),
				});
				return {ok: true, status: 201};
			},
		});
		// missiv's push notifier calls the push server with the global fetch
		const realFetch = globalThis.fetch;
		vi.stubGlobal('fetch', (async (
			input: RequestInfo | URL,
			init?: RequestInit,
		) => {
			const url = String(input instanceof Request ? input.url : input);
			if (url.startsWith(PUSH)) {
				pushes.push({
					url,
					headers: new Headers(init?.headers),
					body: JSON.parse(String(init?.body)),
				});
				return pushServer.request(url, init);
			}
			return realFetch(input, init);
		}) as typeof fetch);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const network = ((input: string | URL | Request, init?: RequestInit) => {
		const url = String(input instanceof Request ? input.url : input);
		if (url.startsWith(MISSIV)) return missiv.app.request(url, init);
		throw new Error(`no such host: ${url}`);
	}) as typeof fetch;

	/** This account's device registered at the push server, as "notify me" does. */
	async function registerDevice(of: ReturnType<typeof newAccount>) {
		const body = JSON.stringify({
			address: of.account!.address,
			domain: APP,
			subscription: {
				endpoint: `https://push.invalid/${of.account!.address}`,
				expirationTime: null,
				keys: {p256dh: 'p256dh', auth: 'auth'},
			},
			keySet: {
				signing: {publicKey: of.keySet.signing.publicKey},
				encryption: {publicKey: of.keySet.encryption.publicKey},
			},
			ownershipSignature: await of.signOwnership(
				of.account!.address,
				originPublicKeyPublicationMessage(APP, of.keySet),
			),
		});
		const response = await pushServer.request(`${PUSH}/api/register`, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				[REQUEST_SIGNATURE_HEADER]: await signRequest(
					{serverOrigin: PUSH, method: 'POST', path: '/api/register', body},
					of.keySet.signing.privateKey,
				),
			},
			body,
		});
		expect(response.status).toBe(200);
	}

	// `signOwnership` stands for connect's getSignatureForPublicKeyPublication:
	// the wallet asked at most once, its answer kept
	function newAccount() {
		const wallet = privateKeyToAccount(generatePrivateKey());
		// its key set in the app, as connect derives it from the origin key
		const keySet = deriveKeySet(generatePrivateKey());
		const walletPrompts = vi.fn(async (message: string) =>
			wallet.signMessage({message}),
		);
		let kept: `0x${string}` | undefined;
		const signOwnership = vi.fn(
			async (_address: string, message: string) =>
				(kept ??= await walletPrompts(message)),
		);
		const account: Account = {
			address: wallet.address.toLowerCase() as `0x${string}`,
			keySet,
		};
		return {account, signOwnership, walletPrompts, keySet};
	}

	function messagingOf(of: ReturnType<typeof newAccount>) {
		return createMessaging({
			config,
			account: writable(of.account),
			signOwnership: of.signOwnership,
			fetch: network,
			inboxTransport: 'poll',
			inboxPollIntervalMs: 20,
		});
	}

	async function registered(of: ReturnType<typeof newAccount>) {
		const messaging = messagingOf(of);
		const stop = hold(messaging);
		await until(messaging, (s) => s.status === 'unregistered');
		await messaging.register();
		await until(messaging, (s) => s.status === 'registered');
		return {messaging, stop};
	}

	it('is unregistered for a new account, and registers on first use with the wallet asked once', async () => {
		const alice = newAccount();
		const messaging = messagingOf(alice);
		const stop = hold(messaging);
		const state = await until(messaging, (s) => s.status === 'unregistered');
		expect(state).toMatchObject({
			status: 'unregistered',
			registering: false,
			otherKey: false,
		});
		expect(alice.signOwnership).not.toHaveBeenCalled(); // never on load

		await messaging.register();
		const done = await until(messaging, (s) => s.status === 'registered');
		expect(done).toMatchObject({
			status: 'registered',
			address: alice.account!.address,
		});
		// the publication message of THIS app's key set, which connect signs
		expect(alice.signOwnership).toHaveBeenCalledWith(
			alice.account!.address,
			originPublicKeyPublicationMessage(APP, alice.keySet),
		);

		// a second instance (a reload) finds it registered and asks nothing
		const again = messagingOf(alice);
		const stopAgain = hold(again);
		await until(again, (s) => s.status === 'registered');
		expect(alice.walletPrompts).toHaveBeenCalledTimes(1);
		stop();
		stopAgain();
	});

	it('is no-account without one', async () => {
		const messaging = createMessaging({
			config,
			account: writable(undefined),
			signOwnership: vi.fn(),
			fetch: network,
		});
		const stop = hold(messaging);
		expect(get(messaging)).toEqual<MessagingState>({status: 'no-account'});
		stop();
	});

	// QA F19: a direct message's push, clicked, opens its conversation
	it('opens the panel on the conversation a clicked DM notification leads to', () => {
		const clicks = writable<{id: number; data?: unknown} | undefined>(
			undefined,
		);
		const messaging = createMessaging({
			config,
			account: writable(undefined),
			signOwnership: vi.fn(),
			fetch: network,
			notificationClicks: clicks,
		});
		expect(get(messaging.panel).open).toBe(false);
		clicks.set({
			id: 1,
			data: {
				missiv: {
					type: 'message',
					domain: config.domain,
					namespace: config.namespace,
					conversationID: 'c',
					messageID: 'm',
					sender: '0x00000000000000000000000000000000000000BB',
				},
			},
		});
		expect(get(messaging.panel)).toMatchObject({
			open: true,
			view: {
				kind: 'conversation',
				address: '0x00000000000000000000000000000000000000bb',
			},
		});
	});

	// QA F13: "Sign in to write." with nothing to click
	it('signs in from no-account, and takes a cancel quietly', async () => {
		const signIn = vi.fn(async () => {});
		const messaging = createMessaging({
			config,
			account: writable(undefined),
			signOwnership: vi.fn(),
			signIn,
			fetch: network,
		});
		await messaging.signIn();
		expect(signIn).toHaveBeenCalledTimes(1);

		const cancelled = createMessaging({
			config,
			account: writable(undefined),
			signOwnership: vi.fn(),
			signIn: async () => {
				throw new Error('cancelled');
			},
			fetch: network,
		});
		await expect(cancelled.signIn()).resolves.toBeUndefined();
		const stop = hold(cancelled);
		expect(get(cancelled)).toEqual<MessagingState>({status: 'no-account'});
		stop();
	});

	it('surfaces a refused registration', async () => {
		const alice = newAccount();
		const bob = newAccount();
		// Alice's key set, proven by Bob's wallet: missiv refuses it
		const messaging = createMessaging({
			config,
			account: writable(alice.account),
			signOwnership: bob.signOwnership,
			fetch: network,
		});
		const stop = hold(messaging);
		await until(messaging, (s) => s.status === 'unregistered');
		await messaging.register();
		const state = get(messaging);
		expect(state.status === 'unregistered' && state.error?.code).toBe(
			'forbidden',
		);
		stop();
	});

	it('sends a direct message, encrypted, that the other reads once accepted, and pushes it to them', async () => {
		const alice = newAccount();
		const bob = newAccount();
		const a = await registered(alice);
		const b = await registered(bob);
		await registerDevice(bob);
		const bobAddress = bob.account!.address;
		const aliceAddress = alice.account!.address;

		const toBob = a.messaging.services!.conversation(bobAddress);
		expect(
			a.messaging.services!.conversation(
				bobAddress.toUpperCase().replace('0X', '0x') as `0x${string}`,
			),
		).toBe(toBob);
		const stopToBob = hold(toBob);
		await until(
			toBob,
			(c: ConversationState) => c.step === 'Fetched' && !!c.otherUser.keySet,
		);
		await toBob.sendMessage('hello bob');

		// Bob sees a request, from Alice
		const list = b.messaging.services!.conversations;
		const stopList = hold(list);
		const requested = await until(
			list,
			(l: ConversationList) => l.step === 'Fetched' && l.numUnaccepted === 1,
		);
		expect(
			requested.step === 'Fetched' && requested.conversations[0].status,
		).toBe('unaccepted');

		// shown as a request, it is read without being answered
		const request = b.messaging.services!.conversation(aliceAddress, {
			read: false,
		});
		const stopRequest = hold(request);
		await until(
			request,
			(c: ConversationState) => c.step === 'Fetched' && c.messages.length === 1,
		);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(get(list)).toMatchObject({step: 'Fetched', numUnaccepted: 1});
		stopRequest();

		// accepted, it is a conversation, and its message reads
		await b.messaging.services!.accept(aliceAddress);
		await until(
			list,
			(l: ConversationList) => l.step === 'Fetched' && l.numUnaccepted === 0,
		);
		const fromAlice = b.messaging.services!.conversation(aliceAddress);
		const stopFromAlice = hold(fromAlice);
		const read = await until(
			fromAlice,
			(c: ConversationState) => c.step === 'Fetched' && c.messages.length === 1,
		);
		expect(read.step === 'Fetched' && read.messages[0]).toMatchObject({
			content: 'hello bob',
		});

		// one push, missiv's, to Bob's wallet under the app's domain, naming no content
		await vi.waitFor(() => expect(pushes).toHaveLength(1));
		expect(pushes[0].url).toBe(`${PUSH}/api/push`);
		expect(pushes[0].headers.get('authorization')).toBe('Bearer missiv-token');
		expect(pushes[0].body).toMatchObject({
			address: bobAddress,
			domain: 'greetings.example',
			message: {
				web_push: 8030,
				notification: {title: 'New message'},
			},
		});
		// its navigate is the app's root with the hand-off of the conversation
		// (missiv 0.5, QA F23), which this app reads back to Alice's conversation
		const navigate = pushes[0].body.message.notification.navigate as string;
		expect(navigate.startsWith(`${APP}/#push-handoff=`)).toBe(true);
		const {handoff} = splitPushHandoff(navigate.slice(navigate.indexOf('#')));
		expect(
			conversationFromNotification(handoff, {
				domain: 'greetings.example',
				namespace: 'demo',
			}),
		).toEqual({with: aliceAddress, recipient: bobAddress});
		expect(pushes[0].body.message.notification.data.missiv).toMatchObject({
			sender: aliceAddress,
			recipient: bobAddress,
		});
		expect(JSON.stringify(pushes[0].body)).not.toContain('hello bob');
		// and the push server delivered it to Bob's device
		await vi.waitFor(() => expect(delivered).toHaveLength(1));
		expect(delivered[0]).toMatchObject({
			endpoint: `https://push.invalid/${bobAddress}`,
			payload: {notification: {title: 'New message'}},
		});

		stopToBob();
		stopList();
		stopFromAlice();
		a.stop();
		b.stop();
	});

	it('rejecting a conversation blocks its sender here: no new message, no push', async () => {
		const alice = newAccount();
		const bob = newAccount();
		const a = await registered(alice);
		const b = await registered(bob);
		const toBob = a.messaging.services!.conversation(bob.account!.address);
		const stopToBob = hold(toBob);
		await until(
			toBob,
			(c: ConversationState) => c.step === 'Fetched' && !!c.otherUser.keySet,
		);
		await toBob.sendMessage('one');
		await vi.waitFor(() => expect(pushes).toHaveLength(1));

		await b.messaging.services!.reject(alice.account!.address);
		await toBob.sendMessage('two');
		const fromAlice = b.messaging.services!.conversation(
			alice.account!.address,
		);
		const stopFromAlice = hold(fromAlice);
		const seen = await until(
			fromAlice,
			(c: ConversationState) => c.step === 'Fetched',
		);
		expect(
			seen.step === 'Fetched' &&
				seen.messages.map((m) => ('content' in m ? m.content : m.error)),
		).toEqual(['one']);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(pushes).toHaveLength(1);

		stopToBob();
		stopFromAlice();
		a.stop();
		b.stop();
	});

	it('says when the wallet declines to sign, and registers on a second try', async () => {
		const alice = newAccount();
		alice.signOwnership.mockRejectedValueOnce(new Error('User rejected'));
		const messaging = messagingOf(alice);
		const stop = hold(messaging);
		await until(messaging, (s) => s.status === 'unregistered');
		await messaging.register();
		const state = get(messaging);
		expect(state.status === 'unregistered' && state.error?.message).toMatch(
			/the wallet did not sign: User rejected/,
		);
		await messaging.register();
		await until(messaging, (s) => s.status === 'registered');
		stop();
	});

	it('refuses accept and reject before registration', async () => {
		const alice = newAccount();
		const messaging = messagingOf(alice);
		const stop = hold(messaging);
		await until(messaging, (s) => s.status === 'unregistered');
		await expect(
			messaging.services!.accept(alice.account!.address),
		).rejects.toThrow(/not registered/);
		stop();
	});
});
