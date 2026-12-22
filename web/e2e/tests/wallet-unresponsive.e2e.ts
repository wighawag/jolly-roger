import type {Page} from '@playwright/test';
import {test, expect, describe} from '../fixtures/test';
import {waitForAppReady} from '../fixtures/test';
import {
	chooseStallingWallet,
	holdStallingChainId,
	installStallingWallet,
	releaseStallingChainId,
	stallingChainIdAsksHeld,
	STALLING_WALLET_ACCOUNTS,
} from '../fixtures/stalling-wallet';
import {LAYOUT_SHELL_ROUTE} from '#app-specific/e2e';

/**
 * A wallet that does not answer in time (QA F24).
 *
 * @etherplay/connect gives a wallet 5 s to answer its chain id and its
 * accounts. A burner on a local dev node that serves one request at a time
 * used to miss that while a heavy read ran, and the user saw "Waiting for
 * Wallet Connection..." and then the raw "Promise timed out after 5000ms".
 * Since connect 0.20.0 the failure says why (`wallet-unresponsive`), and this
 * app answers it in words with a "Try again" that reconnects to the same
 * wallet.
 *
 * The stalling wallet stands in for the slow one: it holds `eth_chainId` until
 * told otherwise. NOTHING IS SENT; the suite claims stalling account 3 anyway
 * (test/e2e-account-claims.test.ts), so the connected address is its own. It
 * connects from the navbar, on a page that carries it (`LAYOUT_SHELL_ROUTE`).
 */
describe('A wallet that does not answer in time', () => {
	const nodeUrl =
		(globalThis as any).process.env.E2E_RPC_URL ||
		`http://127.0.0.1:${(globalThis as any).process.env.E2E_RPC_PORT || '8545'}`;

	const OWN = STALLING_WALLET_ACCOUNTS[3];

	const connectedAddress = (page: Page): Promise<string | undefined> =>
		page.evaluate(
			() =>
				(globalThis as any).get((globalThis as any).context.connection).account
					?.address,
		);

	const isConnectedAsOwn = async (page: Page) =>
		(await page
			.locator('[data-testid="wallet-status"]')
			.getAttribute('data-connected')) === 'true' &&
		(await connectedAddress(page))?.toLowerCase() === OWN.toLowerCase();

	/**
	 * Answer whatever the flow puts up after the retry until connected: the
	 * account picker and, in an app that signs in, the sign-in confirmation. Each
	 * only IF it shows, and every click bounded (see account-panel.e2e.ts).
	 */
	async function settleAfterRetry(page: Page) {
		const deadline = Date.now() + 45_000;
		while (Date.now() < deadline) {
			if (await isConnectedAsOwn(page).catch(() => false)) return;
			const dialog = page.locator('[role="dialog"]').filter({
				hasText: /accounts? available, choose one|confirm sign in/i,
			});
			if (
				await dialog
					.first()
					.isVisible()
					.catch(() => false)
			) {
				await dialog
					.first()
					.locator('.overflow-y-auto > button')
					.first()
					.click({timeout: 5_000})
					.catch(() => {});
				await page
					.getByRole('button', {name: /^sign in$/i})
					.click({timeout: 5_000})
					.catch(() => {});
			}
			await page.waitForTimeout(250);
		}
		expect(
			await isConnectedAsOwn(page),
			'never connected after Try again',
		).toBe(true);
	}

	test('says so in words, and Try again connects once it answers', async ({
		page,
	}) => {
		await installStallingWallet(page, {nodeUrl, stallingAccountIndex: 3});
		await page.goto(LAYOUT_SHELL_ROUTE);
		await waitForAppReady(page);
		await holdStallingChainId(page);

		// Retried for the hydration reason account-panel.e2e.ts explains, until a
		// dialog is up or the flow has started without one.
		const connectButton = page
			.locator('[data-testid="wallet-status"]')
			.getByRole('button', {name: /^connect$/i});
		await expect(async () => {
			if (
				(await connectButton.count()) > 0 &&
				(await connectButton
					.first()
					.isEnabled({timeout: 1000})
					.catch(() => false))
			) {
				await connectButton.click({timeout: 2000});
				await page.waitForTimeout(500);
			}
			expect(
				(await page.locator('[role="dialog"]').count()) > 0 ||
					(await stallingChainIdAsksHeld(page)) > 0,
			).toBe(true);
		}).toPass({timeout: 30_000});
		// An app whose only wallet is this one connects without a list.
		if ((await stallingChainIdAsksHeld(page)) === 0) {
			await chooseStallingWallet(page);
		}
		await expect.poll(() => stallingChainIdAsksHeld(page)).toBeGreaterThan(0);

		// After connect's 5 s: the app's words, never the timeout's.
		const failure = page.locator('[role="dialog"]').filter({
			hasText: 'Your wallet is not responding',
		});
		await expect(failure).toBeVisible({timeout: 20_000});
		await expect(failure).toContainText(
			'Your wallet did not answer within 5 seconds. It may be busy, locked, or waiting for you in another window. Try again in a moment.',
		);
		await expect(failure).not.toContainText(/timed out after/i);

		// The wallet answers again; Try again reconnects to THIS wallet without
		// sending the user back through the picker.
		await releaseStallingChainId(page);
		await failure.getByRole('button', {name: 'Try again'}).click();
		await expect(failure).toBeHidden();
		// No wallet list is answered from here on, so a retry that sent the user
		// back to the picker never connects.
		await settleAfterRetry(page);
	});
});
