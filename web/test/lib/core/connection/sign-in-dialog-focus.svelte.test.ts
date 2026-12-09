import {describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import Harness from './SignInDialogHarness.svelte';

/**
 * Opening the sign-in dialog does not focus the email field when the dialog
 * offers anything else.
 *
 * On a phone a focused field brings the keyboard up, which covered the wallet
 * options below it (demo-fixes DF7, the human's report). The dialog always
 * offers a wallet route beside email (a wallet's button, "Connect a Wallet", or
 * the get-a-wallet buttons when none is installed), so focus goes to the dialog
 * itself, which raises no keyboard. Not focusing the field is not enough: the
 * dialog library then focuses the first field it finds, the same one.
 */
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const emailInput = () =>
	dialog()?.querySelector<HTMLInputElement>(
		'input[placeholder="Enter your email"]',
	);

async function opened() {
	await vi.waitFor(() => expect(emailInput()).toBeTruthy());
	// Focus moves once the dialog's open animation hands it over.
	await vi.waitFor(() =>
		expect(dialog()!.contains(document.activeElement)).toBe(true),
	);
}

describe('the sign-in dialog, on opening', () => {
	it('does not focus the email field beside a wallet', async () => {
		render(Harness, {wallets: [{info: {name: 'Some Wallet', icon: ''}}]});
		await opened();
		expect(document.activeElement).not.toBe(emailInput());
		expect(document.activeElement?.tagName).not.toBe('INPUT');
		expect(document.activeElement).toBe(dialog());
	});

	it('does not focus the email field beside the get-a-wallet options', async () => {
		render(Harness, {wallets: []});
		await opened();
		expect(document.activeElement).not.toBe(emailInput());
		expect(document.activeElement?.tagName).not.toBe('INPUT');
		expect(document.activeElement).toBe(dialog());
	});
});
