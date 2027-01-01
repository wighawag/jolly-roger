import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {get} from 'svelte/store';
import deployments from '#lib/deployments.js';
import {createContext} from '#lib/context/index.js';
import {GUEST_STORAGE, GUEST_WALLET} from '#lib/core/auto-account/index.js';
import {privateLinks} from '#lib/private-links.js';
import {connectionRefusal} from '#lib/core/connection/refusal.js';
import Harness from './PlayersSignInHarness.svelte';

/**
 * PLAYING AS A GUEST, in a real browser over the app's real context, in an app
 * whose players sign in (`AUTO_ACCOUNT.guests`). The node and the faucet are
 * answered here. What is offered where, without a browser, is
 * `players-sign-in.test.ts`; the calls, `guest.test.ts` in core/auto-account.
 */
const places = vi.hoisted(() => ({offered: (_: URL): boolean => true}));
vi.mock('#app-specific', async (importOriginal) => ({
	...(await importOriginal<Record<string, unknown>>()),
	AUTO_ACCOUNT: {
		playersSignIn: true,
		guests: (page: URL) => places.offered(page),
	},
}));
const NODE = 'http://127.0.0.1:1';
const FAUCET = 'http://127.0.0.1:2';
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

/** A node that knows of no money but what the faucet gave. */
const HASH = `0x${'1'.repeat(64)}`;
let claims: string[];
let nodeUp: boolean;
const answers: Record<string, (params: unknown[]) => unknown> = {
	eth_chainId: () => `0x${deployments.chain.id.toString(16)}`,
	eth_blockNumber: () => '0x10',
	eth_gasPrice: () => '0x1',
	// every contract says zero: an app's own reads have an answer, whatever they
	// are, as one that is refused and nobody catches fails the run
	eth_call: () => `0x${'0'.repeat(64 * 32)}`,
	eth_getTransactionCount: () => '0x0',
	eth_getBalance: ([address]) =>
		claims.includes(String(address).toLowerCase())
			? '0xde0b6b3a7640000'
			: '0x0',
	eth_getTransactionReceipt: () => ({
		transactionHash: HASH,
		blockHash: HASH,
		blockNumber: '0x10',
		transactionIndex: '0x0',
		status: '0x1',
		gasUsed: '0x1',
		cumulativeGasUsed: '0x1',
		effectiveGasPrice: '0x1',
		logs: [],
		type: '0x2',
	}),
};
beforeEach(() => {
	localStorage.clear();
	sessionStorage.clear();
	claims = [];
	nodeUp = true;
	installed = [];
	places.offered = () => true;
	const real = window.fetch.bind(window);
	vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		if (url.startsWith(FAUCET)) {
			claims.push(JSON.parse(String(init?.body)).address.toLowerCase());
			return Response.json({txHash: HASH});
		}
		if (!url.startsWith(NODE)) return real(input, init);
		if (!nodeUp) throw new TypeError('Failed to fetch');
		const asked = JSON.parse(String(init?.body));
		const answer = ({id, method, params}: Record<string, any>) => ({
			jsonrpc: '2.0',
			id,
			...(answers[method]
				? {result: answers[method](params ?? [])}
				: {error: {code: -32601, message: `no ${method} here`}}),
		});
		return Response.json(
			Array.isArray(asked) ? asked.map(answer) : answer(asked),
		);
	});
});
const stops: (() => void)[] = [];
/** Whether a page is still making its guest ready, which asks the faucet. */
const preparing: (() => boolean)[] = [];
afterEach(async () => {
	// or it asks in the next test, and is counted there
	await vi.waitFor(
		() => expect(preparing.some((is) => is())).toBe(false),
		10_000,
	);
	preparing.length = 0;
	for (const stop of stops.splice(0)) stop();
	vi.restoreAllMocks();
});

/** The wallets a player has installed. */
let installed: string[] = [];
window.addEventListener('eip6963:requestProvider', () => {
	installed.forEach((name, i) =>
		window.dispatchEvent(
			new CustomEvent('eip6963:announceProvider', {
				detail: Object.freeze({
					info: {uuid: `w${i}`, name, icon: 'data:,', rdns: `test.w${i}`},
					provider: {request: async () => [], on() {}, removeListener() {}},
				}),
			}),
		),
	);
});

const open = () =>
	document.querySelector<HTMLElement>(
		'[data-slot="dialog-content"][data-state="open"]',
	);
const button = (label: string) =>
	[...(open()?.querySelectorAll('button') ?? [])].find(
		(button) => button.textContent?.trim() === label,
	);
const press = async (label: string) =>
	(await vi.waitFor(() => button(label) ?? expect.fail(label))).click();

/** A page of the app, as it is loaded, with every dialog it opens noted. */
async function load() {
	const {context, start} = createContext();
	expect(get(context.fatal)).toBe(undefined);
	const {unmount} = await render(Harness, {app: context});
	const stop = start();
	const seen: string[] = [];
	const watch = new MutationObserver(() => {
		const text = open()?.textContent?.trim();
		if (text && !seen.includes(text)) seen.push(text);
	});
	watch.observe(document, {childList: true, subtree: true});
	const close = () => {
		watch.disconnect();
		unmount();
		stop();
	};
	stops.push(close);
	preparing.push(
		() => !['idle', 'ready'].includes(get(context.autoAccount!).step),
	);
	const {connection} = context;
	return {
		context,
		seen,
		close,
		account: () => {
			const now = get(connection);
			return connection.isTargetStepReached(now)
				? now.account.address.toLowerCase()
				: undefined;
		},
		/** An action, which every send here opens with. */
		act: () =>
			(connection.ensureConnected as () => Promise<unknown>)().then(
				() => undefined,
				(error: unknown) => error,
			),
		settled: () =>
			vi.waitFor(() => {
				const now = get(connection);
				expect(now.step === 'Idle' && now.loading).toBe(false);
			}),
	};
}
type Page = Awaited<ReturnType<typeof load>>;

async function becomeGuest(page: Page, label = 'Play as guest') {
	void page.context.connection.connect();
	await press(label);
	return vi.waitFor(() => page.account() ?? expect.fail('nobody yet'));
}

describe('playing as a guest', () => {
	it.each([[[]], [['First Wallet']], [['First Wallet', 'Second Wallet']]])(
		'is one press, with %j installed, and no other window',
		async (wallets) => {
			installed = wallets;
			const page = await load();
			void page.context.connection.connect();
			await vi.waitFor(() =>
				expect(open()?.textContent).toContain(
					'Kept in this browser only, and lost with its data.',
				),
			);
			for (const name of wallets) expect(open()?.textContent).toContain(name);
			// theirs is no wallet to pick
			expect(get(page.context.connection).wallets).toHaveLength(
				wallets.length + 1,
			);
			expect(button(GUEST_WALLET)).toBe(undefined);
			expect(open()?.querySelector(`img[alt="${GUEST_WALLET}"]`)).toBe(null);

			page.seen.length = 0;
			await press('Play as guest');
			const guest = await vi.waitFor(
				() => page.account() ?? expect.fail('nobody yet'),
			);
			expect(get(page.context.autoAccount!.isGuest)).toBe(true);
			expect(get(page.context.deviceLink!).mine).toBe(true);
			// gas at once, with no first action waited for
			await vi.waitFor(() => expect(claims).toEqual([guest]));
			await vi.waitFor(() => expect(open()).toBe(null));
			expect(page.seen.filter((text) => !text.includes('as guest'))).toEqual(
				[],
			);
		},
	);

	it('goes on with the action that opened the choice', async () => {
		const page = await load();
		const acted = page.act();
		await press('Play as guest');
		await vi.waitFor(() => expect(page.account()).toBeDefined());
		// it is over once the guest is ready, or cannot be, and never as a refusal
		expect(connectionRefusal(await acted)).toBe(undefined);
	});

	it('is the same guest after a reload, with nothing asked', async () => {
		const first = await load();
		const guest = await becomeGuest(first);
		await vi.waitFor(() => expect(claims).toHaveLength(1));
		first.close();

		const second = await load();
		await vi.waitFor(() => expect(second.account()).toBe(guest));
		expect(second.seen).toEqual([]);
	});

	it('is kept when they leave, and offered as who they were', async () => {
		const page = await load();
		const guest = await becomeGuest(page);
		page.context.connection.disconnect();
		expect(get(page.context.autoAccount!.isGuest)).toBe(false);

		void page.context.connection.connect();
		await vi.waitFor(() => expect(button('Continue as guest')).toBeTruthy());
		// said once
		expect(open()?.textContent).not.toContain('Kept in this browser only');
		await press('Continue as guest');
		await vi.waitFor(() => expect(page.account()).toBe(guest));

		// nobody is brought back who left
		page.context.connection.disconnect();
		page.close();
		const next = await load();
		await next.settled();
		expect(next.account()).toBe(undefined);
		expect(await becomeGuest(next, 'Continue as guest')).toBe(guest);
	});

	it('goes on in another browser by their private link, at once', async () => {
		const page = await load();
		const guest = await becomeGuest(page);
		const link = page.context.deviceLink!.link()!;
		// asserted by its shape alone: it is a key, and a failure prints it
		expect(/#private=[\w-]{22}$/.test(link)).toBe(true);
		page.close();

		localStorage.clear();
		const {href} = location;
		history.replaceState(history.state, '', new URL(link).hash);
		privateLinks.install(window);
		expect(location.hash).toBe('');
		const other = await load();
		await vi.waitFor(() => expect(other.account()).toBe(guest));
		expect(get(other.context.autoAccount!.isGuest)).toBe(true);
		expect(other.seen).toEqual([]);
		expect(location.href).toBe(href);
	});

	it('comes back by their own link where they had left', async () => {
		const page = await load();
		const guest = await becomeGuest(page);
		const {hash} = new URL(page.context.deviceLink!.link()!);
		page.context.connection.disconnect();
		page.close();
		history.replaceState(history.state, '', hash);
		privateLinks.install(window);
		const again = await load();
		await vi.waitFor(() => expect(again.account()).toBe(guest));
	});

	it('is who this browser has by now, when another tab changed it', async () => {
		const early = await load();
		const first = await becomeGuest(early);
		early.context.connection.disconnect();
		const words = 'test test test test test test test test test test test junk';
		localStorage.setItem(`${GUEST_STORAGE}mnemonic`, words);
		expect(await becomeGuest(early, 'Continue as guest')).toBe(
			'0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266',
		);
		early.context.connection.disconnect();
		// refused there, and set aside
		localStorage.removeItem(`${GUEST_STORAGE}mnemonic`);
		const third = await becomeGuest(early);
		expect([first, '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266']).not.toContain(
			third,
		);
		expect(localStorage.getItem(`${GUEST_STORAGE}mnemonic`)).toBeTruthy();
	});

	it('makes no guest of a player with no wallet who closes the choice', async () => {
		const page = await load();
		await page.settled();
		const outcome = page.act();
		await vi.waitFor(() => expect(button('Play as guest')).toBeTruthy());
		await press('Close');
		expect(connectionRefusal(await outcome)?.kind).toBe('cancelled');
		expect(page.account()).toBe(undefined);
		expect(localStorage.getItem(`${GUEST_STORAGE}mnemonic`)).toBe(null);
		expect(claims).toEqual([]);
	});

	it('is offered only where the app says, and no guest is made elsewhere', async () => {
		places.offered = (url) => {
			expect(url.href).toBe(location.href);
			return false;
		};
		const page = await load();
		await page.settled();
		void page.context.connection.connect();
		await vi.waitFor(() =>
			expect(open()?.textContent).toMatch(/No Wallet (Detected|App Found)/),
		);
		expect(open()?.textContent).not.toContain('guest');
		await press('Cancel');
		const outcome = page.act();
		await vi.waitFor(() => expect(open()).not.toBe(null));
		await press('Cancel');
		expect(connectionRefusal(await outcome)?.kind).toBe('cancelled');
		expect(page.account()).toBe(undefined);
	});

	it('says what went wrong, and works once it does', async () => {
		const page = await load();
		await page.settled();
		nodeUp = false;
		void page.context.connection.connect();
		await press('Play as guest');
		await vi.waitFor(() =>
			expect(open()?.textContent).toContain('Connection Failed'),
		);
		expect(page.account()).toBe(undefined);
		await press('Dismiss');
		nodeUp = true;
		await becomeGuest(page, 'Continue as guest');
	});
});
