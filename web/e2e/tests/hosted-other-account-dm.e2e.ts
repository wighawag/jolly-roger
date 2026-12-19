import {test, expect, describe} from '../fixtures/test';
import type {Page} from '@playwright/test';
import {getConversationID} from '@missiv/common';
import {MESSAGING_NAMESPACE} from '#app-specific/e2e';

// `with/services`' OWN, where `with/hosted-account` and `with/messaging` meet
// (demo-fixes DF12): a direct message's push for another account, clicked
// while signed in with an account the wallet host keeps (no wallet).

const MESSAGING = !!process.env.E2E_MISSIV;
const MNEMONIC = 'test test test test test test test test test test test junk';

async function readStore(page: Page, name: string) {
	return page.evaluate((storeName) => {
		let value: any;
		(globalThis as any).context[storeName].subscribe((v: any) => (value = v))();
		return value;
	}, name);
}

/** Sign in through the wallet host's popup, as hosted-signin.e2e.ts does. */
async function signInByMnemonic(page: Page, index: number): Promise<void> {
	await expect
		.poll(
			async () =>
				page.evaluate(() => !!(globalThis as any).context?.connection),
			{timeout: 30_000},
		)
		.toBe(true);
	const popupOpening = page.waitForEvent('popup');
	await page.evaluate((mnemonic) => {
		(globalThis as any).context.connection
			.connect({type: 'mnemonic', mnemonic, index: undefined})
			.catch(() => {});
	}, MNEMONIC);
	const popup = await popupOpening;
	await popup.locator(`#account-${index}`).click();
	await popup.locator('#permission-allow').click({timeout: 15_000});
	await expect.poll(() => popup.isClosed(), {timeout: 20_000}).toBe(true);
	await expect
		.poll(async () => (await readStore(page, 'connection'))?.step, {
			timeout: 30_000,
		})
		.toBe('SignedIn');
}

// DF12: connect's `connectToAddress` throws for an account with no wallet, so
// a direct message's notice for another account offered "Switch account" and
// did nothing. It now signs out, then opens the sign-in.
describe('Hosted sign-in - a direct message for another account', () => {
	test.skip(!MESSAGING, 'the run did not start missiv');

	test('"Switch account" signs out and opens the sign-in', async ({page}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto('/demo');
		await signInByMnemonic(page, 6);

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
		await expect(
			page.getByText('For another account (0x0000...0a0a): from 0x0000...0d0d'),
		).toBeVisible({timeout: 30_000});
		await page.getByRole('button', {name: 'Switch account'}).click();

		await expect
			.poll(async () => (await readStore(page, 'connection'))?.step, {
				timeout: 30_000,
			})
			.not.toBe('SignedIn');
		await expect(page.getByRole('dialog', {name: /sign in/i})).toBeVisible({
			timeout: 30_000,
		});
		expect(errors).toEqual([]);
	});
});
