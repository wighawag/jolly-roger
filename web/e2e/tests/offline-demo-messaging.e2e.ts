import {test, expect, describe} from '../fixtures/test';
import {getConversationID} from '@missiv/common';
import {MESSAGING_NAMESPACE} from '#app-specific/e2e';

// `with/services`' OWN, where `with/embedded-chain` and `with/messaging` meet
// (demo-fixes DF4). On `/offline-demo/` the greetings list runs in the world's
// nested context, so every greeting there is the tab's own account's, a fresh
// one the world generated, not the account in the navbar. "Message this
// account" is not offered on one's own greeting, so it is not offered here:
// that context's messaging panel is never mounted, and the button did nothing.

const MESSAGING = !!process.env.E2E_MISSIV;

describe('Offline demo - no "message this account" on the tab account', () => {
	test.skip(!MESSAGING, 'the run did not start missiv');

	test("a greeting sent on the tab's chain offers no conversation", async ({
		page,
	}) => {
		test.setTimeout(240_000);
		await page.goto('/offline-demo');
		await expect(
			page.getByText('This demo runs on a test chain inside this tab'),
		).toBeVisible({timeout: 90_000});

		const message = `Offline author ${Date.now()}`;
		const input = page.getByPlaceholder('Enter your greeting...');
		const send = page.getByRole('button', {name: /send/i});
		await expect(input).toBeEnabled({timeout: 60_000});
		await input.fill(message);
		await expect(send).toBeEnabled({timeout: 30_000});
		await send.click();

		const row = page.getByTestId('message-row').filter({hasText: message});
		await expect(row).toBeVisible({timeout: 60_000});
		await expect(row.getByTestId('message-pending')).toHaveCount(0, {
			timeout: 60_000,
		});
		await expect(row.getByTestId('message-author')).toHaveCount(0);
	});
});

// DF12: the world's nested context built its own messaging, which listened to
// the app's notification clicks for the rest of the visit: each click on a
// direct message's push gave two notices, the world's for its own account.
describe('Offline demo - one notice per notification click', () => {
	test.skip(!MESSAGING, 'the run did not start missiv');

	test("a direct message's push clicked on /offline-demo/ is said once", async ({
		page,
	}) => {
		test.setTimeout(240_000);
		await page.goto('/offline-demo');
		await expect(
			page.getByText('This demo runs on a test chain inside this tab'),
		).toBeVisible({timeout: 90_000});

		// a click on a push for someone, read from the page's URL (QA F23)
		const recipient = '0x00000000000000000000000000000000000a0a0a';
		const sender = '0x00000000000000000000000000000000000d0d0d';
		const handoff = {
			missiv: {
				type: 'message',
				namespace: MESSAGING_NAMESPACE,
				// missiv 0.10 (ADR-0008): `<greater>,<lesser>`, the members lowercased
				conversationID: getConversationID(recipient, sender),
				recipient,
			},
		};
		await page.evaluate(
			(hash) => (location.hash = hash),
			`#push-handoff=${Buffer.from(JSON.stringify(handoff)).toString('base64url')}`,
		);
		const notices = page.getByText(/: from 0x0000\.\.\.0d0d$/);
		await expect(notices.first()).toBeVisible({timeout: 30_000});
		// the app's waits for an account to come back (5 s) before deciding
		await page.waitForTimeout(7_000);
		await expect(notices).toHaveCount(1);
	});
});

// DF19a: the world's nested context is for the tab's generated account, which
// has nothing to be notified of and no one to message: no notify box, and the
// context builds neither notifications nor messaging (before, its messaging
// looked the account up at missiv and listened to notification clicks). Read
// from the world's context itself, which every build puts on `offlineWorld`.
describe('Offline demo - no notifications or messaging of its own', () => {
	test.skip(!MESSAGING, 'the run did not start missiv');

	test('no notify box, and the world builds neither', async ({page}) => {
		test.setTimeout(240_000);
		await page.goto('/offline-demo');
		await expect(
			page.getByText('This demo runs on a test chain inside this tab'),
		).toBeVisible({timeout: 90_000});
		await expect(page.getByPlaceholder('Enter your greeting...')).toBeEnabled({
			timeout: 60_000,
		});

		await expect(page.getByTestId('notify-me')).toHaveCount(0);
		const statuses = await page.evaluate(() => {
			const read = (store: any) => {
				let value: any;
				store.subscribe((v: any) => (value = v))();
				return value?.status;
			};
			const context = (globalThis as any).offlineWorld.context;
			return {
				notifications: read(context.notifications),
				messaging: read(context.messaging),
			};
		});
		expect(statuses).toEqual({
			notifications: 'not-configured',
			messaging: 'not-configured',
		});
	});
});
