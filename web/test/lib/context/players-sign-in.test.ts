import {describe, it, expect, vi, afterEach} from 'vitest';
import {get} from 'svelte/store';
import deployments from '#lib/deployments.js';

/**
 * AN APP WHOSE PLAYERS SIGN IN THEMSELVES (`AUTO_ACCOUNT.playersSignIn`), built
 * with `PUBLIC_AUTO_ACCOUNT`: what the context turns on for it, and what it
 * leaves alone. The choice itself, in a browser, is
 * `players-sign-in.svelte.test.ts`.
 */

const initBurnerWallet = vi.fn((_: Record<string, unknown>) => ({
	cleanup: () => {},
	provider: {request: async () => []},
}));

afterEach(() => {
	vi.resetModules();
	vi.unstubAllGlobals();
	initBurnerWallet.mockClear();
	for (const id of [
		'#lib/kit/env.js',
		'#lib',
		'#app-specific',
		'@etherkit/burner-wallet',
	])
		vi.doUnmock(id);
});

// the import of the whole context: see fatal.test.ts
const IMPORT_TIMEOUT = 120_000;
const CHAIN = String(deployments.chain.id);

async function contextOf(params: {
	env?: Record<string, string>;
	declared?: Record<string, unknown>;
	burner?: boolean;
}) {
	vi.unstubAllGlobals();
	vi.resetModules();
	vi.doMock('#lib/kit/env.js', async (importOriginal) => ({
		...(await importOriginal<Record<string, unknown>>()),
		PUBLIC_NODE_URL: 'http://127.0.0.1:1',
		PUBLIC_FAUCET_API: 'http://127.0.0.1:2',
		PUBLIC_WALLET_HOST: '',
		PUBLIC_USE_BURNER_WALLET: '',
		PUBLIC_IMPERSONATE_ADDRESSES: '',
		PUBLIC_AUTO_ACCOUNT: CHAIN,
		...params.env,
	}));
	vi.doMock('#app-specific', async (importOriginal) => ({
		...(await importOriginal<Record<string, unknown>>()),
		AUTO_ACCOUNT: params.declared ?? {playersSignIn: true},
	}));
	vi.doMock('#lib', async () => ({
		...(await vi.importActual<Record<string, unknown>>('#lib')),
		burnerOverride: params.burner,
	}));
	vi.doMock('@etherkit/burner-wallet', async (importOriginal) => ({
		...(await importOriginal<Record<string, unknown>>()),
		initBurnerWallet,
	}));
	const {createContext} = await import('#lib/context/index.js');
	// the burner is a browser's: only now, so that the modules load as in node
	vi.stubGlobal('window', {
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => true,
		location: {href: 'http://localhost/', origin: 'http://localhost'},
	});
	// and what waits for its wallets to announce themselves never has to
	vi.useFakeTimers({toFake: ['setTimeout', 'setInterval']});
	try {
		return createContext().context;
	} finally {
		vi.clearAllTimers();
		vi.useRealTimers();
	}
}

describe('an app whose players sign in themselves', () => {
	it(
		'has nothing of it while the variable is empty',
		async () => {
			const context = await contextOf({env: {PUBLIC_AUTO_ACCOUNT: ''}});
			expect(context.autoAccount).toBe(undefined);
			expect(get(context.fatal)).toBe(undefined);
			expect(initBurnerWallet).not.toHaveBeenCalled();
		},
		IMPORT_TIMEOUT,
	);

	it.each([undefined, false])(
		'makes them ready and turns no burner on (?burner: %s)',
		async (burner) => {
			const context = await contextOf({burner});
			expect(context.autoAccount?.givesAccount).toBe(false);
			expect(get(context.fatal)).toBe(undefined);
			expect(initBurnerWallet).not.toHaveBeenCalled();
		},
		IMPORT_TIMEOUT,
	);

	it(
		'leaves the burner that PUBLIC_USE_BURNER_WALLET asks for as it is',
		async () => {
			const address = '0x00000000000000000000000000000000000000AA';
			await contextOf({
				env: {
					PUBLIC_USE_BURNER_WALLET: 'true',
					PUBLIC_IMPERSONATE_ADDRESSES: address,
				},
			});
			expect(initBurnerWallet).toHaveBeenCalledTimes(1);
			const [asked] = initBurnerWallet.mock.calls[0];
			expect(asked).not.toHaveProperty('accountCount');
			expect(asked.impersonateAddresses).toHaveLength(1);
		},
		IMPORT_TIMEOUT,
	);

	it(
		'needs no node of its own, which is the burner’s: their wallet has one',
		async () => {
			const context = await contextOf({env: {PUBLIC_NODE_URL: ''}});
			expect(String(get(context.fatal))).not.toContain('PUBLIC_AUTO_ACCOUNT');
			expect(context.autoAccount?.givesAccount).toBe(false);
		},
		IMPORT_TIMEOUT,
	);

	it(
		'refuses to start on another chain, or without a faucet',
		async () => {
			const elsewhere = await contextOf({
				env: {PUBLIC_AUTO_ACCOUNT: '999999999'},
			});
			expect(get(elsewhere.fatal)).toContain('built for chain');
			expect(elsewhere.autoAccount).toBe(undefined);
			const dry = await contextOf({env: {PUBLIC_FAUCET_API: ''}});
			expect(get(dry.fatal)).toContain('PUBLIC_FAUCET_API');
		},
		IMPORT_TIMEOUT,
	);

	it(
		'changes nothing for an app that does not say so',
		async () => {
			const given = await contextOf({declared: {}});
			expect(given.autoAccount?.givesAccount).toBe(true);
			expect(initBurnerWallet).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({accountCount: 1, impersonateAddresses: []}),
			);
			const without = await contextOf({declared: {}, burner: false});
			expect(without.autoAccount).toBe(undefined);
		},
		IMPORT_TIMEOUT,
	);
});
