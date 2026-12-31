import {describe, it, expect, vi, afterEach} from 'vitest';
import {get} from 'svelte/store';
import {TARGET_STEP} from '#lib/core/connection/mode.js';

// The two fatal reasons differ in WHEN they are raised, and that timing is
// forced by hydration (ADR-0002):
//
//   env-derived    -> at construction, identical on server and client, so the
//                     error screen prerenders and hydrates without a mismatch
//   param-derived  -> in start(), because the URL is empty on the server, so
//                     raising it at construction would make the browser's
//                     first render disagree with the prerendered HTML
//
// The public variables are static (inlined at build time) and reach the app
// through `#lib/kit/env.js`, so the env case is exercised by mocking that
// module rather than by setting process.env.

afterEach(() => {
	vi.resetModules();
	vi.unstubAllGlobals();
	vi.doUnmock('#lib/kit/env.js');
	vi.doUnmock('#lib/deployments.js');
	vi.doUnmock('#lib');
});

// Each case re-imports the context module (and with it the whole app barrel)
// to pick up a different mocked env, which costs far more than the 5s default.
//
// A HANG GUARD, NOT A BUDGET, and the number reflects that. The first case pays
// for transforming the entire context graph in one go, and measured cold across
// the tree it runs in 6.5-15s with a long tail. The second case takes ~0.3s,
// because by then the graph is transformed; the whole cost is the first import.
//
// So: high enough that only a real hang trips it, and a real hang still fails
// the suite in two minutes rather than never. Raise it here rather than in a
// fork: this file is identical at every node, and a fork that edits it buys
// itself a conflict on every future alignment.
//
// DO NOT RAISE IT AGAIN. It went 30s -> 120s chasing a flake, and 120s was then
// blown too, by BOTH cases at once including the ~0.3s one - which is the tell,
// because no per-test budget explains a case that does no importing timing out
// beside the one that does. The cause was never this file: vitest defaults to a
// worker per core, each worker holding its own copy of a large module graph, so
// running three of these repos side by side put 48 forks into 8GB of free
// memory and the machine swapped. Everything got ~10x slower and the heaviest
// file was simply the first to hit a wall.
//
// The fix is `maxWorkers` in `vite.config.ts`, where the reasoning and the
// measurements are. If this times out again, look at what else is running
// before you touch this number.
const IMPORT_TIMEOUT = 120_000;

async function loadContextWith(env: Record<string, string>) {
	vi.resetModules();
	// Over the real module, so a variable a level adds (a descendant's own
	// fragment) reads its `.env` value rather than failing as a missing export
	// of the mock; the ones the cases turn are set here.
	vi.doMock('#lib/kit/env.js', async (importOriginal) => ({
		...(await importOriginal<Record<string, unknown>>()),
		PUBLIC_NODE_URL: '',
		PUBLIC_CHAIN_INFO_NODE_URL: '',
		PUBLIC_WALLET_HOST: '',
		PUBLIC_USE_BURNER_WALLET: '',
		PUBLIC_OPERATION_RETENTION_DAYS: '',
		PUBLIC_ENS_NODE_URL: '',
		PUBLIC_ENABLE_SW_IN_DEV: '',
		PUBLIC_FAUCET_LINK: '',
		PUBLIC_FAUCET_API: '',
		PUBLIC_AUTO_ACCOUNT: '',
		...env,
	}));
	// A chain with no RPC of its own, whatever records this checkout was given:
	// a project deployed on a public chain has one in its records, which is an
	// RPC to broadcast through and leaves nothing to be fatal about.
	vi.doMock('#lib/deployments.js', async (importOriginal) => {
		const {default: records} = await importOriginal<{
			default: {chain: Record<string, unknown>};
		}>();
		return {
			default: {
				...records,
				chain: {...records.chain, rpcUrls: {default: {http: []}}},
			},
		};
	});
	return (await import('#lib/context/index.js')).createContext;
}

describe('fatal', () => {
	it(
		'is unset for a valid configuration',
		async () => {
			const createContext = await loadContextWith({});
			const {context} = createContext();
			expect(get(context.fatal)).toBe(undefined);
		},
		IMPORT_TIMEOUT,
	);

	// Only meaningful when this app signs in. With TARGET_STEP set to
	// 'WalletConnected' there is no signer, nothing needs an RPC of its own, and
	// there is no such fatal to assert. Guarded explicitly rather than left to
	// pass vacuously, so flipping the constant does not quietly drop coverage.
	it.runIf(TARGET_STEP === 'SignedIn')(
		'is set at construction when hosted sign-in has no RPC to broadcast through',
		async () => {
			// Hosted sign-in can authenticate an account with NO wallet (email,
			// social), and the local signer then has nothing to fall back to, so an
			// app RPC stops being optional.
			const createContext = await loadContextWith({
				PUBLIC_WALLET_HOST: 'https://wallet.example',
				PUBLIC_NODE_URL: '',
			});
			const {context} = createContext();

			// Known before anything mounts, so the error screen prerenders.
			expect(get(context.fatal)).toEqual(expect.any(String));
		},
		IMPORT_TIMEOUT,
	);

	it.runIf(TARGET_STEP === 'SignedIn')(
		'is unset for wallet-only sign-in with no RPC',
		async () => {
			// The default shape of this template: signs in (so there is a signer),
			// no hosted service, nothing configured. Every account here arrived
			// through a wallet, so the signer can broadcast through it, and refusing
			// to start would make a fresh clone show an error screen for a problem
			// it does not have.
			const createContext = await loadContextWith({
				PUBLIC_WALLET_HOST: '',
				PUBLIC_NODE_URL: '',
			});
			const {context} = createContext();
			expect(get(context.fatal)).toBe(undefined);
		},
		IMPORT_TIMEOUT,
	);

	it(
		'refuses an automatic account meant for another chain, on the server too',
		async () => {
			const createContext = await loadContextWith({
				// no chain an app is built for: some are for mainnet
				PUBLIC_AUTO_ACCOUNT: '999999999',
				PUBLIC_NODE_URL: 'http://127.0.0.1:1',
				PUBLIC_FAUCET_API: 'http://127.0.0.1:2',
			});
			const {context} = createContext();
			expect(get(context.fatal)).toContain('PUBLIC_AUTO_ACCOUNT');
			expect(context.autoAccount).toBe(undefined);
		},
		IMPORT_TIMEOUT,
	);

	it(
		'holds the burner failure back until start()',
		async () => {
			vi.resetModules();
			// `?burner=true` that cannot be honoured: no node URL to point it at.
			vi.doMock('#lib', async () => ({
				...(await vi.importActual<Record<string, unknown>>('#lib')),
				burnerOverride: true,
			}));
			const createContext = await loadContextWith({});
			const {context, start} = createContext();

			// Construction stays quiet: the server cannot see the query param, so
			// raising it here would break hydration.
			expect(get(context.fatal)).toBe(undefined);

			// start() is the browser phase, so give it the bits it touches.
			vi.stubGlobal('window', {
				addEventListener: () => {},
				removeEventListener: () => {},
			});
			const stop = start();
			expect(get(context.fatal)).toEqual(expect.any(String));
			stop();
		},
		IMPORT_TIMEOUT,
	);
});
