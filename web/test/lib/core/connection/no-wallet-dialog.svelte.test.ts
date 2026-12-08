import {describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import Harness from './NoWalletFlowHarness.svelte';

/**
 * The "No Wallet Detected" dialog offers ONE Cancel.
 *
 * The flow draws its own Cancel under the wallet entry whenever the dialog has
 * no other sign-in option, and that is exactly when it shows NoWalletFlow in
 * its primary layout. NoWalletFlow used to be handed `onCancel` and drew a
 * second one beside it (demo-fixes DF2, seen on a phone with no wallet app).
 */
describe('the no-wallet dialog', () => {
	it('has a single Cancel, and it cancels the connection', async () => {
		const onCancel = vi.fn();
		const screen = await render(Harness, {onCancel});

		const dialog = () => document.querySelector('[role="dialog"]');
		await vi.waitFor(() =>
			expect(dialog()?.textContent).toMatch(/No Wallet (Detected|App Found)/),
		);

		const cancels = [...dialog()!.querySelectorAll('button')].filter(
			(b) => b.textContent?.trim() === 'Cancel',
		);
		expect(cancels).toHaveLength(1);

		await screen.getByRole('button', {name: 'Cancel', exact: true}).click();
		expect(onCancel).toHaveBeenCalledOnce();
	});
});
