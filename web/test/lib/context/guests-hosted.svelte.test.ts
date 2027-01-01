import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {get} from 'svelte/store';
import deployments from '#lib/deployments.js';
import {createContext} from '#lib/context/index.js';
import Harness from './PlayersSignInHarness.svelte';

/**
 * PLAYING AS A GUEST beside email and the rest (`PUBLIC_WALLET_HOST`), which is
 * this branch's own sign-in choice. Everything else of a guest is
 * `guests.svelte.test.ts`.
 */
vi.mock('#app-specific', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	AUTO_ACCOUNT: {playersSignIn: true, guests: true},
}));
vi.mock('#lib/kit/env.js', async (importOriginal) => {
	const {default: deployments} = await import('#lib/deployments.js');
	return {
		...(await importOriginal<Record<string, unknown>>()),
		PUBLIC_AUTO_ACCOUNT: String(deployments.chain.id),
		PUBLIC_NODE_URL: 'http://127.0.0.1:1',
		PUBLIC_FAUCET_API: 'http://127.0.0.1:2',
		PUBLIC_USE_BURNER_WALLET: '',
		PUBLIC_WALLET_HOST: 'http://127.0.0.1:3',
	};
});

beforeEach(() => {
	localStorage.clear();
	sessionStorage.clear();
	const real = window.fetch.bind(window);
	// a node that says which chain it is, and zero for what a contract is asked
	const answers: Record<string, string> = {
		eth_chainId: `0x${deployments.chain.id.toString(16)}`,
		eth_call: `0x${'0'.repeat(64 * 32)}`,
	};
	vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		if (!url.startsWith('http://127.0.0.1:1')) return real(input, init);
		const {id, method} = JSON.parse(String(init?.body));
		return Response.json(
			method in answers
				? {jsonrpc: '2.0', id, result: answers[method]}
				: {jsonrpc: '2.0', id, error: {code: -32601, message: 'no'}},
		);
	});
});
afterEach(() => vi.restoreAllMocks());

const open = () =>
	document.querySelector<HTMLElement>(
		'[data-slot="dialog-content"][data-state="open"]',
	);

it('is a way in beside email, and signs in with no other window', async () => {
	const {context} = createContext();
	expect(get(context.fatal)).toBe(undefined);
	await render(Harness, {app: context});
	void context.connection.connect();
	await vi.waitFor(() => {
		expect(open()?.textContent).toContain('Sign in with Email');
		expect(open()?.textContent).toContain('Play as guest');
	});
	const buttons = [...open()!.querySelectorAll('button')];
	const labels = buttons.map((button) => button.textContent?.trim());
	// a small phone shows it without scrolling
	expect(labels.indexOf('Play as guest')).toBeLessThan(
		labels.indexOf('Sign in with Email'),
	);

	const seen = new Set<string>();
	const watch = new MutationObserver(() => {
		const text = open()?.textContent?.trim();
		if (text && !text.includes('as guest')) seen.add(text);
	});
	watch.observe(document, {childList: true, subtree: true});
	buttons[labels.indexOf('Play as guest')].click();
	await vi.waitFor(() => expect(get(context.connection).step).toBe('SignedIn'));
	await vi.waitFor(() => expect(open()).toBe(null));
	watch.disconnect();
	expect([...seen]).toEqual([]);
	expect(get(context.autoAccount!.isGuest)).toBe(true);
});
