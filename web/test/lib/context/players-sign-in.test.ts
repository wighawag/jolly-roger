import {describe, it, expect, vi, afterEach} from 'vitest';
import {get} from 'svelte/store';
import deployments from '#lib/deployments.js';
import {memory} from '../core/device-link/memory.js';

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
		localStorage: memory(),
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

	describe('and may be guests', () => {
		const declared = {playersSignIn: true, guests: true};

		it(
			'has nothing of it unless the app says so and the variable is set',
			async () => {
				const silent = await contextOf({});
				expect(silent.autoAccount?.guest).toBe(undefined);
				expect(silent.deviceLink).toBe(undefined);
				const off = await contextOf({
					declared,
					env: {PUBLIC_AUTO_ACCOUNT: ''},
				});
				expect(off.autoAccount).toBe(undefined);
			},
			IMPORT_TIMEOUT,
		);

		it(
			'offers them, and the private link they keep, beside a burner that is as it was',
			async () => {
				const context = await contextOf({
					declared,
					env: {PUBLIC_USE_BURNER_WALLET: 'true'},
				});
				expect(context.autoAccount?.givesAccount).toBe(false);
				expect(context.autoAccount?.guest?.offer()).toEqual({known: false});
				expect(context.deviceLink).toBeDefined();
				expect(initBurnerWallet).toHaveBeenCalledTimes(1);
				expect(initBurnerWallet.mock.calls[0][0]).not.toHaveProperty(
					'accountCount',
				);
			},
			IMPORT_TIMEOUT,
		);

		it(
			'offers them where the app says, asked each time with the page',
			async () => {
				const asked: string[] = [];
				let here = false;
				const context = await contextOf({
					declared: {
						playersSignIn: true,
						guests: (page: URL) => (asked.push(page.href), here),
					},
				});
				expect(context.autoAccount?.guest?.offer()).toBe(undefined);
				here = true;
				expect(context.autoAccount?.guest?.offer()).toEqual({known: false});
				expect(new Set(asked)).toEqual(new Set(['http://localhost/']));
			},
			IMPORT_TIMEOUT,
		);

		it(
			'offers none with ?burner=false, and the rest stays',
			async () => {
				const context = await contextOf({declared, burner: false});
				expect(context.autoAccount?.givesAccount).toBe(false);
				expect(context.autoAccount?.guest).toBe(undefined);
				expect(context.deviceLink).toBe(undefined);
				expect(get(context.fatal)).toBe(undefined);
			},
			IMPORT_TIMEOUT,
		);

		it(
			'needs a node, which is the guest’s to use',
			async () => {
				const context = await contextOf({
					declared,
					env: {PUBLIC_NODE_URL: ''},
				});
				expect(get(context.fatal)).toContain('PUBLIC_NODE_URL');
			},
			IMPORT_TIMEOUT,
		);
	});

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
