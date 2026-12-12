import {describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {writable} from 'svelte/store';
import Harness from './KeepSignedInFlowHarness.svelte';

/**
 * Where the connection flow asks to keep a sign-in on this device, and its
 * hosted sign-ins: in core's own views of the chooser, the confirm screen and
 * the combined account chooser (`core/connection/flow/`), from the sign-in
 * choice the flow is given.
 */

const A1 = '0x1111111111111111111111111111111111111111';
const A2 = '0x2222222222222222222222222222222222222222';
const WALLET = {info: {name: 'Some Wallet', icon: '', uuid: 'w1', rdns: 'w1'}};
const connected = (wallet: Record<string, unknown> = {}) => ({
	mechanism: {type: 'wallet', name: WALLET.info.name, address: A1},
	wallets: [WALLET],
	wallet: {info: WALLET.info, status: 'connected', ...wallet},
	pendingRequests: [],
});

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

describe('keeping a sign-in, in the connection flow', () => {
	it('offers it for a hosted sign-in in the chooser, beside Google and Facebook', async () => {
		const state = writable<Record<string, unknown>>({
			step: 'MechanismToChoose',
			wallets: [WALLET],
			pendingRequests: [],
		});
		const calls: unknown[][] = [];
		render(Harness, {state, calls});
		await vi.waitFor(() =>
			expect(
				dialog()?.querySelector('[data-testid="keep-signed-in-hosted"]'),
			).toBeTruthy(),
		);
		const google = [...dialog()!.querySelectorAll('button')].find((b) =>
			b.textContent?.includes('Continue with Google'),
		)!;
		google.click();
		expect(calls).toEqual([
			['connect', {type: 'oauth', provider: {id: 'google'}, usePopup: false}],
		]);
	});

	it('offers it for a wallet sign-in on the confirm screen', async () => {
		const state = writable<Record<string, unknown>>({
			step: 'WalletConnected',
			...connected(),
		});
		render(Harness, {state, calls: []});
		await vi.waitFor(() =>
			expect(
				dialog()?.querySelector('[data-testid="keep-signed-in-wallet"]'),
			).toBeTruthy(),
		);
	});

	it('offers it for a wallet sign-in in the combined account chooser', async () => {
		const state = writable<Record<string, unknown>>({
			step: 'ChooseWalletAccount',
			...connected({accounts: [A1, A2]}),
		});
		render(Harness, {state, calls: []});
		await vi.waitFor(() =>
			expect(
				dialog()?.querySelector('[data-testid="keep-signed-in-wallet"]'),
			).toBeTruthy(),
		);
	});
});
