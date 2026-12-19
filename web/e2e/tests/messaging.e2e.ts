import {test, expect, describe} from '../fixtures/test';
import {keptSignInOrigins} from '../fixtures/account-data';
import type {BrowserContext, Page} from '@playwright/test';
import {getConversationID} from '@missiv/common';
import {MESSAGING_NAMESPACE} from '#app-specific/e2e';

/**
 * `with/messaging`, end to end, with TWO browsers (two contexts, two accounts,
 * two sockets): a message in the domain's chat room seen by the other; a direct
 * message sent, received as a request, accepted and read; and missiv's push of
 * it recorded for the recipient's device, which turned "notify me" on.
 *
 * missiv runs beside the notifier (scripts/run-e2e-tests.sh, web/notifier/
 * serve.ts), its pushes going to the RECORDING push server, so the push is
 * asserted from `/recorded`. As in greeting-notifications.e2e.ts, the browser's
 * push subscription is stubbed: a headless Chromium has no push service.
 *
 * ITS OWN ACCOUNT INDEX (7). The burner generates its accounts per browser
 * context, so the second browser, connected at the same index, is another
 * account. Messaging is off chain; the one transaction is the greeting "a
 * greeting's author" sends from this index (DF4).
 *
 * The direct conversation is opened through the panel's store
 * (`messaging.panel.openConversation`), which the demo's "message this
 * account" button calls: the recipient has no greeting on this chain to click.
 */
test.use({walletAccountIndex: 7});

const PUSH_SERVER = process.env.E2E_PUSH_SERVER!;
const MISSIV = process.env.E2E_MISSIV;
const RECIPIENT_ENDPOINT = `https://push.invalid/e2e-messaging-${Date.now()}`;

/** The stubs greeting-notifications.e2e.ts explains: a granted permission, a fixed subscription. */
async function stubPush(context: BrowserContext, endpoint: string) {
	await context.grantPermissions(['notifications']);
	await context.addInitScript((endpoint) => {
		const N = (globalThis as any).Notification;
		if (N) {
			Object.defineProperty(N, 'permission', {get: () => 'granted'});
			N.requestPermission = async () => 'granted';
		}
		let subscription: unknown = null;
		const proto = (globalThis as any).PushManager?.prototype;
		if (!proto) return;
		proto.getSubscription = async () => subscription;
		proto.subscribe = async () => {
			const json = {
				endpoint,
				expirationTime: null,
				keys: {p256dh: 'e2e-p256dh', auth: 'e2e-auth'},
			};
			subscription = {
				...json,
				toJSON: () => json,
				unsubscribe: async () => {
					subscription = null;
					return true;
				},
			};
			return subscription;
		};
	}, endpoint);
}

async function accountOf(page: Page): Promise<string> {
	const address = await page.evaluate(() => {
		let value: string | undefined;
		(globalThis as any).context.account.subscribe(
			(v: string | undefined) => (value = v),
		)();
		return value;
	});
	expect(address).toBeTruthy();
	return address!.toLowerCase();
}

/** Open the panel and register with missiv (one wallet signature, on first use). */
async function joinChat(page: Page) {
	await page.getByTestId('messaging-launcher').click();
	const panel = page.getByTestId('messaging-panel');
	await expect(panel).toBeVisible();
	await panel.getByTestId('messaging-tab-room').click();
	const register = panel.getByTestId('messaging-register');
	await expect(register.or(panel.getByTestId('room-composer'))).toBeVisible({
		timeout: 30_000,
	});
	if (await register.isVisible()) await register.click();
	await expect(panel).toHaveAttribute('data-status', 'registered', {
		timeout: 30_000,
	});
	await expect(panel.getByTestId('room-composer')).toBeVisible({
		timeout: 30_000,
	});
	return panel;
}

type Recorded = {endpoint: string; payload: any};
async function recorded(): Promise<Recorded[]> {
	return (await (await fetch(`${PUSH_SERVER}/recorded`)).json()) as Recorded[];
}

describe('Messaging - a chat room and direct messages, two browsers', () => {
	describe.configure({mode: 'serial'});

	test.skip(!MISSIV || !PUSH_SERVER, 'the run did not start missiv');

	test('a room message, a direct message accepted and read, and its push', async ({
		connectedPage,
		browser,
		baseURL,
		connectWallet,
	}) => {
		test.setTimeout(240_000);
		const sender = connectedPage;

		// the recipient: a second browser, notified on this device
		// The sign-in kept, as the fixture's own page keeps it: the pages the
		// push opens in this browser load the app afresh.
		const context = await browser.newContext({
			storageState: {cookies: [], origins: keptSignInOrigins(baseURL)},
		});
		await stubPush(context, RECIPIENT_ENDPOINT);
		const recipient = await context.newPage();
		try {
			await recipient.goto('/demo');
			await expect(
				recipient.getByPlaceholder('Enter your greeting...'),
			).toBeVisible({timeout: 30_000});
			await recipient
				.getByRole('button', {name: /^connect$/i})
				.first()
				.click();
			await connectWallet(recipient, {fund: false});

			const toggle = recipient.getByTestId('notify-me');
			await recipient.getByTestId('notify-me-on').click({timeout: 30_000});
			await expect(toggle).toHaveAttribute('data-status', 'on', {
				timeout: 30_000,
			});

			const senderAddress = await accountOf(sender);
			const recipientAddress = await accountOf(recipient);
			expect(senderAddress).not.toBe(recipientAddress);

			// both join; the recipient turns on direct messages in the pane's
			// Direct tab: missiv's sender on the same subscription (DF19c)
			const senderPanel = await joinChat(sender);
			const recipientPanel = await joinChat(recipient);
			await recipientPanel.getByTestId('messaging-tab-direct').click();
			const directSwitch = recipientPanel.getByTestId(
				'direct-notifications-switch',
			);
			await expect(directSwitch).toHaveAttribute('aria-checked', 'false', {
				timeout: 30_000,
			});
			await directSwitch.click();
			await expect(directSwitch).toHaveAttribute('aria-checked', 'true', {
				timeout: 30_000,
			});
			await expect(toggle).toHaveAttribute('data-status', 'on');
			await recipientPanel.getByTestId('messaging-tab-room').click();

			// a message in the room, seen by the other browser
			const roomMessage = `Room ${Date.now()}`;
			await senderPanel
				.getByTestId('room-composer')
				.getByRole('textbox')
				.fill(roomMessage);
			await senderPanel
				.getByTestId('room-composer')
				.getByRole('button')
				.click();
			await expect(
				recipientPanel
					.getByTestId('room-message')
					.filter({hasText: roomMessage}),
			).toHaveAttribute('data-from', senderAddress, {timeout: 30_000});

			// a direct message to the recipient, encrypted to their verified key
			await sender.evaluate(
				(address) =>
					(globalThis as any).context.messaging.panel.openConversation(address),
				recipientAddress,
			);
			const conversation = senderPanel.getByTestId('messaging-conversation');
			await expect(conversation).toHaveAttribute('data-with', recipientAddress);
			const direct = `Secret ${Date.now()}`;
			await conversation
				.getByTestId('direct-composer')
				.getByRole('textbox')
				.fill(direct, {timeout: 30_000});
			await conversation
				.getByTestId('direct-composer')
				.getByRole('button')
				.click();
			await expect(
				conversation.getByTestId('direct-message').filter({hasText: direct}),
			).toBeVisible({timeout: 30_000});

			// the recipient: a request from the sender, read before it is answered
			await recipientPanel.getByTestId('messaging-tab-direct').click();
			const request = recipientPanel.locator(
				`[data-testid="inbox-item"][data-address="${senderAddress}"]`,
			);
			await expect(request.first()).toHaveAttribute('data-accepted', 'false', {
				timeout: 30_000,
			});
			await request.first().click();
			const received = recipientPanel.getByTestId('messaging-conversation');
			await expect(received).toHaveAttribute('data-accepted', 'false');
			await expect(
				received.getByTestId('direct-message').filter({hasText: direct}),
			).toBeVisible({timeout: 30_000});

			// accepted: a conversation, answerable
			await received.getByTestId('conversation-accept').click();
			await expect(received).toHaveAttribute('data-accepted', 'true', {
				timeout: 30_000,
			});
			await expect(received.getByTestId('direct-composer')).toBeVisible();
			await expect(
				received.getByTestId('direct-message').filter({hasText: direct}),
			).toBeVisible();

			// QA F15: a room message's author opens a direct conversation with
			// them, offered on others' messages only
			await recipientPanel.getByTestId('messaging-tab-room').click();
			await recipientPanel
				.getByTestId('room-message')
				.filter({hasText: roomMessage})
				.getByTestId('room-message-author')
				.click();
			const fromRoom = recipientPanel.getByTestId('messaging-conversation');
			await expect(fromRoom).toHaveAttribute('data-with', senderAddress, {
				timeout: 30_000,
			});
			await expect(
				fromRoom.getByTestId('direct-message').filter({hasText: direct}),
			).toBeVisible({timeout: 30_000});
			await senderPanel.getByTestId('messaging-tab-room').click();
			await expect(
				senderPanel.getByTestId('room-message').filter({hasText: roomMessage}),
			).toBeVisible();
			await expect(
				senderPanel
					.getByTestId('room-message')
					.filter({hasText: roomMessage})
					.getByTestId('room-message-author'),
			).toHaveCount(0);

			// missiv pushed it to the recipient's device, once, with no content
			await expect
				.poll(
					async () =>
						(await recorded()).filter(
							(push) =>
								push.endpoint === RECIPIENT_ENDPOINT &&
								push.payload?.notification?.title === 'New message',
						).length,
					{timeout: 60_000, intervals: [500]},
				)
				.toBe(1);
			const push = (await recorded()).find(
				(entry) =>
					entry.endpoint === RECIPIENT_ENDPOINT &&
					entry.payload?.notification?.title === 'New message',
			)!;
			expect(push.payload.notification.body).toContain(
				senderAddress.slice(0, 6),
			);
			expect(JSON.stringify(push.payload)).not.toContain(direct);

			// DF19c: the greetings stopped here, direct messages still come here:
			// this subscription keeps missiv's sender, only the trigger service's
			// leaves it
			await recipient.evaluate(() =>
				(globalThis as any).context.messaging.panel.close(),
			);
			await expect(recipientPanel).toBeHidden();
			await recipient.getByTestId('notify-me-off').click();
			await expect(toggle).toHaveAttribute(
				'data-status',
				/^(off|unregistered)$/,
				{timeout: 30_000},
			);
			const origin = new URL(recipient.url()).origin;
			const status = await (
				await fetch(
					`${PUSH_SERVER}/api/registered/${recipientAddress}/${encodeURIComponent(origin)}/${encodeURIComponent(RECIPIENT_ENDPOINT)}`,
				)
			).json();
			expect(status).toMatchObject({registered: true, senders: ['missiv']});
			const again = `Again ${Date.now()}`;
			await sender.evaluate(
				(address) =>
					(globalThis as any).context.messaging.panel.openConversation(address),
				recipientAddress,
			);
			await expect(conversation).toHaveAttribute('data-with', recipientAddress);
			await conversation
				.getByTestId('direct-composer')
				.getByRole('textbox')
				.fill(again, {timeout: 30_000});
			await conversation
				.getByTestId('direct-composer')
				.getByRole('button')
				.click();
			await expect
				.poll(
					async () =>
						(await recorded()).filter(
							(entry) =>
								entry.endpoint === RECIPIENT_ENDPOINT &&
								entry.payload?.notification?.title === 'New message',
						).length,
					{timeout: 60_000, intervals: [500]},
				)
				.toBe(2);
			await recipient.getByTestId('messaging-launcher').click();
			await expect(recipientPanel).toBeVisible();

			// QA F19: clicking it opens that conversation in the open tab, without
			// reloading it. A headless Chromium cannot show nor click a system
			// notification, so the worker's real `notificationclick` handler is
			// dispatched there, on the notification this push becomes (its data
			// and navigate, as `notificationFromPush` keeps them).
			await recipient.evaluate(() => {
				(globalThis as any).context.messaging.panel.close();
				(globalThis as any).__notReloaded = true;
			});
			await expect(recipientPanel).toBeHidden();
			const worker =
				context.serviceWorkers()[0] ??
				(await context.waitForEvent('serviceworker'));
			await worker.evaluate((notification: any) => {
				const event = new Event('notificationclick');
				Object.defineProperty(event, 'notification', {
					value: {
						data: {...notification.data, navigate: notification.navigate},
						close() {},
					},
				});
				self.dispatchEvent(event);
			}, push.payload.notification);
			await expect(
				recipientPanel.getByTestId('messaging-conversation'),
			).toBeVisible({timeout: 15_000});
			expect(
				await recipient.evaluate(() => {
					const g = globalThis as any;
					let view: any;
					g.context.messaging.panel.subscribe((s: any) => (view = s.view))();
					return {view, notReloaded: g.__notReloaded === true};
				}),
			).toEqual({
				view: {kind: 'conversation', address: senderAddress},
				notReloaded: true,
			});

			// QA F23: where the worker never runs (Safari's Declarative Web Push),
			// the click only loads the push's navigate, the app's root with the
			// conversation's hand-off in its fragment. A page loaded on it opens
			// that conversation and removes the hand-off from its URL.
			const navigate: string = push.payload.notification.navigate;
			const fragment = navigate.slice(navigate.indexOf('#'));
			expect(fragment).toMatch(/^#push-handoff=/);
			const landed = await context.newPage();
			await landed.goto(`/${fragment}`);
			const landedPanel = landed.getByTestId('messaging-conversation');
			await expect(landedPanel).toHaveAttribute('data-with', senderAddress, {
				timeout: 30_000,
			});
			expect(new URL(landed.url()).hash).toBe('');
			await landed.close();

			// and the same push opened by another account (the sender's browser,
			// connected as the sender) is not a conversation of theirs: it says
			// whom it is for and offers the switch
			const short = (address: string) =>
				`${address.slice(0, 6)}...${address.slice(-4)}`;
			await sender.evaluate(() =>
				(globalThis as any).context.messaging.panel.close(),
			);
			await sender.goto(`/${fragment}`);
			await expect(
				sender.getByText(
					`For another account (${short(recipientAddress)}): from ${short(senderAddress)}`,
				),
			).toBeVisible({timeout: 30_000});
			await expect(
				sender.getByRole('button', {name: 'Switch account'}),
			).toBeVisible();
			await expect(sender.getByTestId('messaging-conversation')).toBeHidden();
		} finally {
			await context.close();
		}
	});
});

// DF4: a greeting's "message this account" is for others' greetings: on one's
// own it is no conversation, and on `/offline-demo/` (`with/services`) every
// greeting is the tab's own account's, whose panel is never mounted.
describe("Messaging - a greeting's author", () => {
	test.skip(!MISSIV, 'the run did not start missiv');

	test("offered on others' greetings only", async ({
		connectedPage,
		submitGreeting,
		browser,
	}) => {
		test.setTimeout(120_000);
		const greeting = `Author ${Date.now()}`;
		await submitGreeting(connectedPage, greeting);
		const own = connectedPage
			.getByTestId('message-row')
			.filter({hasText: greeting});
		await expect(own).toHaveAttribute(
			'data-account',
			await accountOf(connectedPage),
			{ignoreCase: true},
		);
		await expect(own.getByTestId('message-author')).toHaveCount(0);

		// another browser, no account: the same greeting is someone else's. It
		// reads the chain's last `maxMessages` (10) greetings, so this fails only
		// if the parallel workers post more than that in between.
		const context = await browser.newContext();
		try {
			const other = await context.newPage();
			await other.goto('/demo');
			await expect(
				other
					.getByTestId('message-row')
					.filter({hasText: greeting})
					.getByTestId('message-author'),
			).toBeVisible({timeout: 30_000});
		} finally {
			await context.close();
		}
	});
});

// QA F13: with no account the panel said "Sign in to write." with nothing to
// click; it now signs in from there, then offers to join.
describe('Messaging - before an account', () => {
	test.skip(!MISSIV, 'the run did not start missiv');

	test('the panel signs in, then offers to join', async ({
		page,
		connectWallet,
	}) => {
		await page.goto('/demo');
		await expect(page.getByPlaceholder('Enter your greeting...')).toBeVisible({
			timeout: 30_000,
		});
		await page.getByTestId('messaging-launcher').click();
		const panel = page.getByTestId('messaging-panel');
		await expect(panel).toBeVisible();
		await panel.getByTestId('messaging-tab-room').click();
		await panel.getByTestId('messaging-sign-in').click();
		// the connection flow opens OVER the panel, and takes the click (a trial
		// click: actionable, nothing pressed). Its first dialog is "Confirm sign
		// in" with a wallet only, "Sign In" where a wallet host offers email and
		// social sign-in too (`with/services`).
		await page
			.getByRole('dialog', {name: /sign in/i})
			.getByRole('button')
			.first()
			.click({trial: true, timeout: 30_000});
		// the fixture drives the first `[role="dialog"]`, which the panel also is
		await page.evaluate(() =>
			(globalThis as any).context.messaging.panel.close(),
		);
		await connectWallet(page, {fund: false});
		await page.getByTestId('messaging-launcher').click();
		await panel.getByTestId('messaging-tab-room').click();
		await expect(panel.getByTestId('messaging-register')).toBeVisible({
			timeout: 30_000,
		});
	});
});

/**
 * A push's hand-off (`#push-handoff=...`, QA F23) for a direct message to
 * `recipient` from `sender`, as missiv's push carries it: the page reads it
 * from its URL as a click on that push.
 */
function handoffFor(recipient: string, sender: string): string {
	const handoff = {
		missiv: {
			type: 'message',
			namespace: MESSAGING_NAMESPACE,
			// missiv 0.10 (ADR-0008): `<greater>,<lesser>`, the members lowercased
			conversationID: getConversationID(recipient, sender),
			recipient: recipient.toLowerCase(),
		},
	};
	return `#push-handoff=${Buffer.from(JSON.stringify(handoff)).toString('base64url')}`;
}

const SENDER = '0x00000000000000000000000000000000000d0d0d';
const short = (address: string) =>
	`${address.slice(0, 6)}...${address.slice(-4)}`;

// DF12: a direct message's push for another account than the one connected.
// connect's `connectToAddress` throws without a wallet, so with nobody
// connected the notice's "Switch account" did nothing.
describe('Messaging - a direct message for another account', () => {
	test.skip(!MISSIV, 'the run did not start missiv');

	test('with nobody signed in, it offers to sign in, and the sign-in opens', async ({
		page,
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const recipient = '0x00000000000000000000000000000000000a0a0a';
		await page.goto(`/${handoffFor(recipient, SENDER)}`);
		await expect(
			page.getByText(`For ${short(recipient)}: from ${short(SENDER)}`),
		).toBeVisible({timeout: 30_000});
		await expect(
			page.getByRole('button', {name: 'Switch account'}),
		).toHaveCount(0);
		await page.getByRole('button', {name: 'Sign in', exact: true}).click();
		await expect(page.getByRole('dialog', {name: /sign in/i})).toBeVisible({
			timeout: 30_000,
		});
		expect(errors).toEqual([]);
	});

	test("with a wallet, it switches to the wallet's other account and opens the conversation", async ({
		connectedPage,
		walletAccounts,
	}) => {
		test.setTimeout(120_000);
		const page = connectedPage;
		const me = await accountOf(page);
		const recipient = (await walletAccounts(page))
			.map((address) => address.toLowerCase())
			.find((address) => address !== me)!;
		await page.goto(`/${handoffFor(recipient, SENDER)}`);
		await expect(
			page.getByText(
				`For another account (${short(recipient)}): from ${short(SENDER)}`,
			),
		).toBeVisible({timeout: 30_000});
		await page.getByRole('button', {name: 'Switch account'}).click();
		// the wallet holds it: the app asks it to sign in as that account
		const confirm = page.getByRole('dialog', {name: /confirm sign in/i});
		await expect(confirm).toBeVisible({timeout: 30_000});
		await confirm.getByRole('button', {name: 'Sign In'}).click();
		await expect.poll(() => accountOf(page), {timeout: 30_000}).toBe(recipient);
		await expect
			.poll(
				() =>
					page.evaluate(() => {
						let view: any;
						(globalThis as any).context.messaging.panel.subscribe(
							(s: any) => (view = s.open ? s.view : undefined),
						)();
						return view;
					}),
				{timeout: 30_000},
			)
			.toEqual({kind: 'conversation', address: SENDER});
	});
});

// DF13: joining opened a new socket for the account, which emptied the room's
// list ("Connecting...", then "No message yet.") before its backlog refilled it.
describe("Messaging - joining keeps the room's lines", () => {
	test.skip(!MISSIV, 'the run did not start missiv');

	test('no empty list between the lines before joining and after', async ({
		connectedPage,
		browser,
		connectWallet,
	}) => {
		test.setTimeout(180_000);
		// someone else's line in the room first
		const context = await browser.newContext();
		try {
			const other = await context.newPage();
			await other.goto('/demo');
			await other
				.getByRole('button', {name: /^connect$/i})
				.first()
				.click({timeout: 30_000});
			await connectWallet(other, {fund: false});
			const otherPanel = await joinChat(other);
			const page = connectedPage;
			await page.getByTestId('messaging-launcher').click();
			const panel = page.getByTestId('messaging-panel');
			await panel.getByTestId('messaging-tab-room').click();
			// the room is rate limited by IP, which every browser of the run
			// shares: a refused line is said again
			let line = '';
			await expect(async () => {
				line = `Before joining ${Date.now()}`;
				const composer = otherPanel.getByTestId('room-composer');
				await composer.getByRole('textbox').fill(line);
				await composer.getByRole('button').click();
				await expect(
					panel.getByTestId('room-message').filter({hasText: line}),
				).toBeVisible({timeout: 5_000});
			}).toPass({timeout: 60_000, intervals: [2_000]});
			// every state of the list from now on
			await page.evaluate(() => {
				const g = globalThis as any;
				g.__roomStates = [];
				const record = () => {
					const room = document.querySelector('[data-testid="messaging-room"]');
					g.__roomStates.push({
						lines: document.querySelectorAll('[data-testid="room-message"]')
							.length,
						text: room?.textContent ?? '',
					});
				};
				record();
				new MutationObserver(record).observe(document.body, {
					subtree: true,
					childList: true,
					characterData: true,
				});
			});
			await panel.getByTestId('messaging-register').click();
			await expect(panel.getByTestId('room-composer')).toBeVisible({
				timeout: 30_000,
			});
			await expect(
				panel.getByTestId('room-message').filter({hasText: line}),
			).toBeVisible();
			const states: {lines: number; text: string}[] = await page.evaluate(
				() => (globalThis as any).__roomStates,
			);
			expect(states.filter((s) => s.lines === 0)).toEqual([]);
			expect(states.some((s) => /Connecting to the chat/.test(s.text))).toBe(
				false,
			);
		} finally {
			await context.close();
		}
	});
});
