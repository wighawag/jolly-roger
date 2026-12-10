import {describe, it, expect, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';
import {render} from 'vitest-browser-svelte';
import Harness from './SignInDialogHarness.svelte';

/**
 * The sign-in dialog's email field submits like a form: Enter (or a phone
 * keyboard's Go) signs in with the typed address, as "Sign in with Email" does
 * (demo-fixes DF8, the human's report: Enter did nothing). The field is an
 * email field the browser validates, so an empty address submits nothing.
 */
const wallets = [{info: {name: 'Some Wallet', icon: ''}}];
const emailSignIn = (email: string) => ({type: 'email', mode: 'otp', email});

async function openedWith(connect: (mechanism: unknown) => void) {
	render(Harness, {wallets, connect});
	const field = page.getByPlaceholder('Enter your email');
	await expect.element(field).toBeVisible();
	return {field};
}

describe('the sign-in dialog, signing in by email', () => {
	it('signs in with the typed address on Enter', async () => {
		const connect = vi.fn();
		const {field} = await openedWith(connect);
		await field.fill('someone@example.com');
		await userEvent.keyboard('{Enter}');
		await vi.waitFor(() =>
			expect(connect).toHaveBeenCalledWith(emailSignIn('someone@example.com')),
		);
		expect(connect).toHaveBeenCalledTimes(1);
	});

	it('still signs in from the button', async () => {
		const connect = vi.fn();
		const {field} = await openedWith(connect);
		await field.fill('someone@example.com');
		await page.getByRole('button', {name: 'Sign in with Email'}).click();
		await vi.waitFor(() =>
			expect(connect).toHaveBeenCalledWith(emailSignIn('someone@example.com')),
		);
		expect(connect).toHaveBeenCalledTimes(1);
	});

	it('submits nothing with no address', async () => {
		const connect = vi.fn();
		const {field} = await openedWith(connect);
		await field.click();
		await userEvent.keyboard('{Enter}');
		await page.getByRole('button', {name: 'Sign in with Email'}).click();
		// give a submit, had there been one, the time to reach connect
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(connect).not.toHaveBeenCalled();
	});

	// DF15: on Firefox for Android, a popup opened with the keyboard still up
	// leaves this tab a layout viewport taller than the screen once the code
	// typed in the popup closes the popup's keyboard. Signing in first lets go
	// of the field, so the keyboard goes away before the popup opens.
	it('lets go of the field before signing in', async () => {
		let focusedAtConnect: Element | null = null;
		const connect = vi.fn(() => {
			focusedAtConnect = document.activeElement;
		});
		const {field} = await openedWith(connect);
		await field.fill('someone@example.com');
		await userEvent.keyboard('{Enter}');
		await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(1));
		expect(focusedAtConnect).not.toBe(field.element());
		expect((focusedAtConnect as Element | null)?.tagName).not.toBe('INPUT');
	});
});
