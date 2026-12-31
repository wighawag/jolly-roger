import {describe, it, expect, vi, beforeEach} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {get} from 'svelte/store';
import {createContext} from '#lib/context/index.js';
import {connectionRefusal} from '#lib/core/connection/refusal.js';
import Harness from './PlayersSignInHarness.svelte';

/**
 * THE SIGN-IN CHOICE, in a real browser, over the app's real context, for an app
 * whose players sign in themselves and a build with `PUBLIC_AUTO_ACCOUNT`. Its
 * other half, what the context turns on, is `players-sign-in.test.ts`.
 */
vi.mock('#app-specific', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	AUTO_ACCOUNT: {playersSignIn: true},
}));
vi.mock('#lib/kit/env.js', async (importOriginal) => {
	const {default: deployments} = await import('#lib/deployments.js');
	return {
		...(await importOriginal<Record<string, unknown>>()),
		PUBLIC_AUTO_ACCOUNT: String(deployments.chain.id),
		PUBLIC_NODE_URL: 'http://127.0.0.1:1',
		PUBLIC_FAUCET_API: 'http://127.0.0.1:2',
		PUBLIC_USE_BURNER_WALLET: '',
		PUBLIC_WALLET_HOST: '',
	};
});

/** Two wallets, so that there is a choice: one alone is connected at once. */
const wallets = ['First Wallet', 'Second Wallet'].map((name, i) => ({
	info: {uuid: `w${i}`, name, icon: 'data:,', rdns: `test.w${i}`},
	provider: {request: vi.fn(async () => []), on() {}, removeListener() {}},
}));
const announce = () => {
	for (const detail of wallets)
		window.dispatchEvent(
			new CustomEvent('eip6963:announceProvider', {
				detail: Object.freeze(detail),
			}),
		);
};
window.addEventListener('eip6963:requestProvider', announce);

const open = () =>
	document.querySelector<HTMLElement>(
		'[data-slot="dialog-content"][data-state="open"]',
	);

beforeEach(() => localStorage.clear());

describe('with nobody signed in', () => {
	it.each(['ensureConnected', 'connect'] as const)(
		'%s() opens the choice, and closing it is only that',
		async (call) => {
			const {context} = createContext();
			expect(get(context.fatal)).toBe(undefined);
			expect(context.autoAccount?.givesAccount).toBe(false);
			render(Harness, {app: context});
			await vi.waitFor(() =>
				expect(get(context.connection).wallets).toHaveLength(2),
			);

			const {connection} = context;
			// one of the two, whose types share no signature
			const act: () => Promise<unknown> = () =>
				call === 'connect'
					? connection.connect()
					: connection.ensureConnected();
			const outcome = act().then(
				() => undefined,
				(error: unknown) => error,
			);
			await vi.waitFor(() => {
				expect(open()?.textContent).toContain('First Wallet');
				expect(open()?.textContent).toContain('Second Wallet');
			});
			expect(open()?.textContent).not.toContain('Burner');

			[...open()!.querySelectorAll('button')]
				.find((button) => button.textContent?.trim() === 'Close')!
				.click();
			await vi.waitFor(() => expect(open()).toBe(null));
			const error = await outcome;
			// `connect()` is over once the choice is open
			if (call === 'ensureConnected')
				expect(connectionRefusal(error)?.kind).toBe('cancelled');
			expect(get(context.autoAccount!)).toEqual({step: 'idle'});
		},
	);
});
