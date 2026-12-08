import {test, expect, describe} from '../fixtures/test';

describe('Demo Page - Greetings Registry', () => {
	// All these tests submit greetings from the SAME burner account against the
	// SAME shared contract, and the GreetingsRegistry keeps only ONE message per
	// account (a new setMessage replaces the previous one). Under the global
	// fullyParallel config they would overwrite each other's message mid-test,
	// which is exactly what made "should replace previous message from same
	// account" flaky. Run them serially so each test owns the account's single
	// message for the duration of its assertions.
	// See work/notes/findings/e2e-demo-tests-share-one-burner-account.md
	describe.configure({mode: 'serial'});

	test('should show input field for greeting', async ({page}) => {
		await page.goto('/demo');

		// Check that the greeting input is visible
		await expect(page.getByPlaceholder('Enter your greeting...')).toBeVisible();

		// Check that the send button is visible
		await expect(page.getByRole('button', {name: /send/i})).toBeVisible();
	});

	test('should show send button as disabled when input is empty', async ({
		page,
	}) => {
		await page.goto('/demo');

		// Wait for the input to be visible first
		await expect(page.getByPlaceholder('Enter your greeting...')).toBeVisible({
			timeout: 10000,
		});

		const sendButton = page.getByRole('button', {name: /send/i});

		// Button should be disabled when input is empty
		await expect(sendButton).toBeDisabled();

		// Type something
		await page.getByPlaceholder('Enter your greeting...').fill('Hello!');

		// Button should now be enabled. It stays disabled while the app context
		// is still initializing (loading state), which can take a while under
		// parallel test load, so allow a generous timeout.
		await expect(sendButton).toBeEnabled({timeout: 30000});
	});

	test('should connect wallet and submit when clicking send', async ({
		connectedPage,
		connectWallet,
		authoriseBrowser,
		waitForTransaction,
	}) => {
		const page = connectedPage;

		// Use a unique greeting for this test
		const uniqueGreeting = `Connect test ${Date.now()}`;

		// Fill in a greeting
		const input = page.getByPlaceholder('Enter your greeting...');
		await input.fill(uniqueGreeting);

		// Wait for the send button to be enabled
		const sendButton = page.getByRole('button', {name: /send/i});
		await expect(sendButton).toBeEnabled({timeout: 10000});

		// Click send
		await sendButton.click();

		// Under parallel load the connection may still be re-establishing, in
		// which case sending re-opens the connect flow (e.g. the account picker).
		// The connect helper walks whatever dialogs appear and returns quickly
		// when none do.
		await connectWallet(page);

		// A fresh browser holds a key the account has never authorised, so the
		// first send is answered with the flow that authorises it (and funds it)
		// rather than reaching the chain. The send is not lost: it waits, and the
		// app offers it back once the authorisation lands.
		await authoriseBrowser(page);

		// Wait for the transaction to complete
		await waitForTransaction(page);

		// The greeting should appear in the messages list
		const messageCard = page
			.locator('[class*="rounded-lg border px-4 py-3"]')
			.filter({
				hasText: uniqueGreeting,
			});
		await expect(messageCard).toBeVisible({timeout: 60000});

		// Wallet should be connected (balance shown in navbar)
		const navbarBalance = page.locator('text=/\\d+\\.?\\d*\\s*ETH/');
		await expect(navbarBalance.first()).toBeVisible({timeout: 10000});
	});

	test('should show wallet as connected after submitting', async ({
		connectedPage,
		submitGreeting,
	}) => {
		const page = connectedPage;

		await submitGreeting(page, `Wallet test ${Date.now()}`);

		// The wallet is still connected after the write. Assert the app's own
		// connection flag rather than the navbar balance text: the balance renders
		// empty while loading, so asserting on it tested render timing, not
		// connection state.
		await expect(page.locator('[data-testid="wallet-status"]')).toHaveAttribute(
			'data-connected',
			'true',
		);
	});

	test('should submit a greeting and see it in the list', async ({
		connectedPage,
		submitGreeting,
	}) => {
		const page = connectedPage;
		const uniqueGreeting = `E2E Test ${Date.now()}`;

		// submitGreeting asserts the row appears AND settles, which is exactly what
		// this test is about.
		await submitGreeting(page, uniqueGreeting);
		await expect(page.getByText(uniqueGreeting)).toBeVisible();

		// Filed under the ACCOUNT the user signed in as, not under the key this
		// browser signs with. The app sends `setMessageFor` through a signer
		// registered as the account's delegate, so the registry records the
		// account - which is the address the user chose and can be recognised by.
		const addresses = await page.evaluate(() => {
			const read = (store: any) => {
				let value: any;
				store.subscribe((v: any) => (value = v))();
				return value;
			};
			const context = (globalThis as any).context;
			return {
				account: read(context.account),
				signer: read(context.signerExecutor)?.address,
			};
		});
		const row = page
			.locator('[data-testid="message-row"]')
			.filter({hasText: uniqueGreeting});
		const filedUnder = (await row.getAttribute('data-account'))?.toLowerCase();

		expect(filedUnder).toBe(String(addresses.account).toLowerCase());
		expect(filedUnder).not.toBe(String(addresses.signer).toLowerCase());
	});

	test('should display existing messages with avatars', async ({page}) => {
		await page.goto('/demo');

		// No `waitForLoadState('networkidle')` here. The app polls the chain, so the
		// network is never idle for 500ms and that wait ran until the 120s test
		// timeout - which then tore the page down mid-navigation and surfaced as a
		// confusing `net::ERR_ABORTED; maybe frame was detached?`. Wait for the UI
		// that the assertions actually need instead.
		await expect(page.getByPlaceholder('Enter your greeting...')).toBeVisible({
			timeout: 30000,
		});

		const rows = page.locator('[data-testid="message-row"]');
		const emptyState = page.getByText(/no messages yet|be the first/i);

		// The list settles into exactly one of two states. Note `.first()` goes on
		// the COMBINED locator: putting it on each branch before `.or()` leaves the
		// result matching both again, which trips strict mode.
		await expect(rows.or(emptyState).first()).toBeVisible({timeout: 30000});

		// The claim under test: when rows render, each carries an avatar image.
		// Previously this read a count into a plain `expect`, so a row that had not
		// finished rendering its avatar failed instead of being waited for.
		if ((await rows.count()) > 0) {
			await expect(rows.first().locator('img').first()).toBeVisible();
		}
	});

	test('should show "Just now" for recent messages', async ({
		connectedPage,
		submitGreeting,
	}) => {
		const page = connectedPage;
		const uniqueGreeting = `Fresh message ${Date.now()}`;

		await submitGreeting(page, uniqueGreeting);

		// Scope the timestamp to THIS message's row. `getByText('Just now').first()`
		// passed as long as any row was recent, so it could go green on a sibling
		// test's message while this one had not landed.
		const row = page
			.locator('[data-testid="message-row"]')
			.filter({hasText: uniqueGreeting});
		await expect(row.getByText('Just now')).toBeVisible();
	});

	test('should clear input after successful submission', async ({
		connectedPage,
		submitGreeting,
	}) => {
		const page = connectedPage;
		const input = page.getByPlaceholder('Enter your greeting...');

		await submitGreeting(page, `Clear test ${Date.now()}`);

		await expect(input).toBeEnabled();
		await expect(input).toHaveValue('');
	});

	test('should replace previous message from same account', async ({
		connectedPage,
		submitGreeting,
	}) => {
		const page = connectedPage;

		// The contract allows only ONE message per account - new messages replace old ones
		const timestamp = Date.now();
		const message1 = `First ${timestamp}`;
		const message2 = `Second ${timestamp}`;

		// Each submit is only complete once it has settled on-chain; submitting the
		// second while the first was still in flight was a source of flake.
		await submitGreeting(page, message1);
		await submitGreeting(page, message2);

		// The invariant that actually holds: one message per account. After the
		// replacement, message2 is present and message1 is gone.
		await expect(page.getByText(message2)).toBeVisible();
		await expect(page.getByText(message1)).toHaveCount(0);
	});
});

describe('Demo Page - Accessibility', () => {
	test('should have proper heading hierarchy', async ({page}) => {
		await page.goto('/demo');

		// There should be exactly one h1
		await expect(page.locator('h1')).toHaveCount(1);
	});

	test('should have accessible form elements', async ({page}) => {
		await page.goto('/demo');

		// Input should have a placeholder (acts as label)
		const input = page.getByPlaceholder('Enter your greeting...');
		await expect(input).toBeVisible();

		// Button should be accessible
		const button = page.getByRole('button', {name: /send/i});
		await expect(button).toBeVisible();
	});
});

/**
 * "Do not ask again on this device" at sign-in (core/connection/sign-in-choice).
 * Off by default for a wallet: connect then keeps no signed-in account, so a
 * reload asks to sign in again (and the account data, encrypted, is unreadable
 * until it does). On, as before: a reload is signed in at once.
 *
 * Here because it connects the default account, which this file already
 * claims (test/e2e-account-claims.test.ts); it sends nothing.
 */
describe('Sign-in: do not ask again on this device', () => {
	// The app's default, which the fixture does not take (see `keepWalletSignIn`).
	test.use({keepWalletSignIn: false});

	const confirmSignIn = (page: import('@playwright/test').Page) =>
		page.getByRole('dialog').filter({hasText: /confirm sign in/i});

	test('off by default: nothing kept, a reload asks to sign in', async ({
		connectedPage: page,
	}) => {
		expect(
			await page.evaluate(() => localStorage.getItem('__origin_account')),
		).toBeNull();

		await page.reload();
		await expect(confirmSignIn(page)).toBeVisible({timeout: 30_000});
		await expect(page.getByTestId('keep-signed-in-wallet')).toBeVisible();
		await expect(
			page.getByTestId('keep-signed-in-wallet').getByRole('checkbox'),
		).not.toBeChecked();
	});

	describe('on', () => {
		test.use({keepWalletSignIn: true});

		test('the account is kept: a reload is signed in at once', async ({
			connectedPage: page,
		}) => {
			expect(
				await page.evaluate(() => localStorage.getItem('__origin_account')),
			).not.toBeNull();

			await page.reload();
			await expect(
				page.locator('[data-testid="wallet-status"]'),
			).toHaveAttribute('data-connected', 'true', {timeout: 30_000});
			await expect(confirmSignIn(page)).toHaveCount(0);
		});
	});
});
