import {afterEach, describe, it, expect, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import type {ChainConnection} from '#lib/core/connection/types.js';
import type {AutoAccountState} from '#lib/core/auto-account/index.js';
import {
	createDeviceLink,
	playerAddress,
	privateLink,
	takeArrival,
} from '#lib/core/device-link/index.js';
import {memory} from './memory.js';

const MINE = 'test test test test test test test test test test test junk';
const THEIRS =
	'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
/** whose words are a wallet's own */
const WALLETS =
	'legal winner thank year wave sausage worth useful legal winner thank yellow';
const KEY = 'burner-wallet:mnemonic';
const OTHERS = 'others';
const WALLET = 'Burner Wallet';
const PAGE = {origin: 'https://game.example', pathname: '/play/'};
const hashOf = (phrase: string) => new URL(privateLink(PAGE, phrase)).hash;

type State = {
	step: string;
	loading?: boolean;
	mechanism?: {type: string; name?: string};
	account?: {address: string};
};
const on = (phrase: string, name = WALLET): State => ({
	step: 'WalletConnected',
	mechanism: {type: 'wallet', name},
	account: {address: playerAddress(phrase)},
});

/** A page of a browser: who it has, the link it was opened with, who it is on. */
function page(options: {
	has?: Record<string, string>;
	opened?: string;
	session?: Record<string, string>;
	back?: State;
	beforeSwitch?: () => Promise<unknown>;
	packaged?: boolean;
	byRequest?: boolean;
}) {
	const localStorage = memory(options.has);
	const sessionStorage = memory(options.session);
	const reload = vi.fn();
	const forget = vi.fn();
	let brought = options.opened;
	let listener: (() => void) | undefined;
	const arrivals = {
		take: () => {
			const hash = brought;
			brought = undefined;
			return hash;
		},
		onArrival: (then: () => void) => {
			listener = then;
			return () => (listener = undefined);
		},
	};
	const arrived = takeArrival(localStorage, arrivals, OTHERS);

	const state = writable<State>({step: 'Idle', loading: true});
	const disconnect = vi.fn(() => state.set({step: 'Idle', loading: false}));
	const connection = {
		subscribe: state.subscribe,
		isTargetStepReached: (s: State) => s.step === 'WalletConnected',
		disconnect,
	} as unknown as ChainConnection;
	const auto = writable<AutoAccountState>({step: 'idle'});
	/** whoever is connected stays; else the player whose key the browser has */
	const connect = vi.fn(async () => {
		if (get(state).step === 'Idle')
			state.set(on(localStorage.getItem(KEY) ?? MINE));
	});
	const acting = writable(false);
	const deviceLink = createDeviceLink({
		browser: {location: {reload}, localStorage, sessionStorage},
		forget,
		page: () => (options.packaged ? undefined : PAGE),
		connection,
		autoAccount: {subscribe: auto.subscribe, connect},
		walletName: WALLET,
		byRequest: options.byRequest,
		arrivals,
		arrived,
		othersKey: OTHERS,
		query: () => '?match=7',
		acting,
		beforeSwitch: options.beforeSwitch,
	});
	return {
		deviceLink,
		localStorage,
		reload,
		forget,
		disconnect,
		connect,
		acting,
		auto,
		who: () => get(state).account?.address,
		/** the connection has brought back who was here last, or nobody */
		restored: () => state.set(options.back ?? {step: 'Idle', loading: false}),
		paste(hash: string) {
			brought = hash;
			listener?.();
		},
	};
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
afterEach(() => {
	vi.useRealTimers();
});

describe('the private link', () => {
	it('is there for the player this browser was given, and nobody else', () => {
		const p = page({has: {[KEY]: MINE}, back: on(MINE)});
		expect(p.deviceLink.link()).toBeUndefined();
		expect(get(p.deviceLink).mine).toBe(false);
		p.restored();
		expect(get(p.deviceLink).mine).toBe(true);
		expect(p.deviceLink.link()).toBe(privateLink(PAGE, MINE, '?match=7'));

		// a wallet of their own is not in a link of ours
		const own = page({has: {[KEY]: MINE}, back: on(THEIRS, 'MetaMask')});
		own.restored();
		expect(get(own.deviceLink).mine).toBe(false);
		expect(own.deviceLink.link()).toBeUndefined();
	});

	it('is none, and says so, where this page opens on this device only', () => {
		const p = page({has: {[KEY]: MINE}, back: on(MINE), packaged: true});
		p.restored();
		expect(get(p.deviceLink).noAddress).toBe(true);
		expect(p.deviceLink.link()).toBeUndefined();
	});

	it('says when it cannot be given, another tab having switched player', () => {
		const p = page({has: {[KEY]: MINE}, back: on(MINE)});
		p.restored();
		p.localStorage.setItem(KEY, THEIRS);
		expect(p.deviceLink.link()).toBeUndefined();
		expect(get(p.deviceLink).failed).toBe(true);
	});

	it('is never in what the store says, nor are the other players’ words', () => {
		const p = page({
			has: {[KEY]: MINE, [OTHERS]: JSON.stringify([THEIRS])},
			opened: hashOf(THEIRS),
			back: on(MINE),
		});
		p.deviceLink.start();
		p.restored();
		p.deviceLink.refresh();
		const said = JSON.stringify(get(p.deviceLink));
		expect(said).toContain(playerAddress(THEIRS));
		expect(said).not.toMatch(/abandon|junk|private=/);
	});
});

describe('a private link opened', () => {
	it('where nobody plays, is the player, before the wallet reads its key', async () => {
		const p = page({opened: hashOf(THEIRS)});
		expect(p.localStorage.getItem(KEY)).toBe(THEIRS);
		p.restored();
		p.deviceLink.start();
		await settle();
		expect(p.who()).toBe(playerAddress(THEIRS));
		expect(get(p.deviceLink).asks).toBeUndefined();
		expect(p.reload).not.toHaveBeenCalled();
	});

	it('where that player is already, asks nothing', () => {
		const p = page({has: {[KEY]: THEIRS}, opened: hashOf(THEIRS)});
		p.deviceLink.start();
		expect(get(p.deviceLink).asks).toBeUndefined();
	});

	it('where another one is, asks, and keeps them whatever the answer', async () => {
		const p = page({
			has: {[KEY]: MINE},
			opened: hashOf(THEIRS),
			back: on(MINE),
		});
		// the server knows of no link, so the first render says nothing of it
		expect(get(p.deviceLink).asks).toBeUndefined();
		p.deviceLink.start();
		p.restored();
		expect(get(p.deviceLink).asks).toBe('switch');
		expect(p.localStorage.getItem(KEY)).toBe(MINE);
		p.deviceLink.dismiss();
		expect(get(p.deviceLink).asks).toBeUndefined();
		await p.deviceLink.accept();
		expect(p.reload).not.toHaveBeenCalled();

		p.paste(hashOf(THEIRS));
		expect(get(p.deviceLink).asks).toBe('switch');
		await p.deviceLink.accept();
		expect(p.localStorage.getItem(KEY)).toBe(THEIRS);
		expect(JSON.parse(p.localStorage.getItem(OTHERS)!)).toEqual([MINE]);
		expect(p.reload).toHaveBeenCalledTimes(1);
	});

	it('where somebody plays with a wallet of their own, asks too', async () => {
		const loaded = page({
			opened: hashOf(THEIRS),
			back: on(MINE, 'MetaMask'),
		});
		loaded.deviceLink.start();
		loaded.restored();
		await settle();
		expect(get(loaded.deviceLink).asks).toBe('switch');
		expect(loaded.disconnect).not.toHaveBeenCalled();
		await loaded.deviceLink.accept();
		expect(loaded.disconnect).toHaveBeenCalled();
		expect(loaded.reload).toHaveBeenCalledTimes(1);

		const open = page({back: on(MINE, 'MetaMask')});
		open.deviceLink.start();
		open.paste(hashOf(THEIRS));
		open.restored();
		await settle();
		expect(get(open.deviceLink).asks).toBe('switch');
		expect(open.reload).not.toHaveBeenCalled();
		// who says no does not become them at the next connection
		open.deviceLink.dismiss();
		expect(open.localStorage.getItem(KEY)).toBeNull();
		expect(JSON.parse(open.localStorage.getItem(OTHERS)!)).toEqual([THEIRS]);
		expect(open.forget).toHaveBeenCalledTimes(1);
	});

	it('takes the place of one still asked about, who is not kept as the player', async () => {
		for (const second of [MINE, THEIRS]) {
			const p = page({back: on(WALLETS, 'MetaMask')});
			p.deviceLink.start();
			p.restored();
			p.paste(hashOf(THEIRS));
			await settle();
			p.paste(hashOf(second));
			await settle();
			expect(get(p.deviceLink).asks).toBe('switch');
			expect(p.localStorage.getItem(KEY)).toBe(second);
			p.deviceLink.dismiss();
			expect(p.localStorage.getItem(KEY)).toBeNull();
			expect(JSON.parse(p.localStorage.getItem(OTHERS)!)).toContain(THEIRS);
		}
	});

	it('refused, sets aside nobody else, and closes whatever the browser says', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		for (const meanwhile of ['another plays', 'full'] as const) {
			const p = page({back: on(WALLETS, 'MetaMask')});
			p.deviceLink.start();
			p.restored();
			p.paste(hashOf(THEIRS));
			await settle();
			if (meanwhile === 'another plays') p.localStorage.setItem(KEY, MINE);
			else
				p.localStorage.setItem = () => {
					throw new Error('full');
				};
			p.deviceLink.dismiss();
			expect(get(p.deviceLink).asks).toBeUndefined();
			expect(p.localStorage.getItem(KEY)).toBe(
				meanwhile === 'full' ? THEIRS : MINE,
			);
			expect(p.forget).not.toHaveBeenCalled();
		}
	});

	it('is not followed by whoever says no after all, or acts meanwhile', async () => {
		for (const meanwhile of ['dismiss', 'act', 'prepare'] as const) {
			let synced = () => {};
			const p = page({
				has: {[KEY]: MINE},
				opened: hashOf(THEIRS),
				back: on(MINE),
				beforeSwitch: () => new Promise<void>((done) => (synced = done)),
			});
			p.deviceLink.start();
			p.restored();
			const going = p.deviceLink.accept();
			if (meanwhile === 'dismiss') p.deviceLink.dismiss();
			else if (meanwhile === 'act') p.acting.set(true);
			else p.auto.set({step: 'gas'});
			synced();
			await going;
			p.acting.set(false);
			p.auto.set({step: 'idle'});
			expect(p.localStorage.getItem(KEY)).toBe(MINE);
			expect(p.disconnect).not.toHaveBeenCalled();
			expect(p.reload).not.toHaveBeenCalled();
			expect(get(p.deviceLink).busy).toBe(false);
		}
	});

	it('that lost a part, says so and opens nobody', () => {
		const p = page({opened: hashOf(THEIRS).slice(0, -1)});
		p.deviceLink.start();
		expect(get(p.deviceLink).asks).toBe('broken');
		expect(p.localStorage.getItem(KEY)).toBeNull();
	});

	it('in a tab where nobody plays yet, opens the page again as them', async () => {
		const p = page({});
		p.deviceLink.start();
		p.paste(hashOf(THEIRS));
		// not known yet who is here
		await settle();
		expect(p.reload).not.toHaveBeenCalled();
		p.restored();
		await settle();
		expect(p.localStorage.getItem(KEY)).toBe(THEIRS);
		expect(p.reload).toHaveBeenCalledTimes(1);
	});
});

describe('switching to another player of this browser', () => {
	const two = {[KEY]: MINE, [OTHERS]: JSON.stringify([THEIRS])};

	it('sends what is left to share first, as the one who leaves', async () => {
		const seen: unknown[] = [];
		const p = page({
			has: two,
			back: on(MINE),
			beforeSwitch: async () =>
				void seen.push(p.localStorage.getItem(KEY), p.who()),
		});
		p.restored();
		p.deviceLink.refresh();
		const {others} = get(p.deviceLink);
		expect(others).toEqual([playerAddress(THEIRS)]);
		const going = p.deviceLink.playAs(others[0]);
		expect(get(p.deviceLink).busy).toBe(true);
		await going;
		expect(seen).toEqual([MINE, playerAddress(MINE)]);
		expect(p.localStorage.getItem(KEY)).toBe(THEIRS);
		expect(p.disconnect).toHaveBeenCalled();
		expect(p.reload).toHaveBeenCalledTimes(1);
	});

	it('does not wait for ever for a server that does not answer', async () => {
		vi.useFakeTimers();
		const p = page({has: two, beforeSwitch: () => new Promise(() => {})});
		p.restored();
		const going = p.deviceLink.playAs(playerAddress(THEIRS));
		await vi.advanceTimersByTimeAsync(3_000);
		await going;
		expect(p.reload).toHaveBeenCalledTimes(1);
	});

	it('goes on when the last sync fails', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const p = page({
			has: two,
			beforeSwitch: () => Promise.reject(new Error('offline')),
		});
		p.restored();
		await p.deviceLink.playAs(playerAddress(THEIRS));
		expect(p.reload).toHaveBeenCalledTimes(1);
	});

	it('that the browser refuses to write, says so and changes nothing', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const p = page({has: two, back: on(MINE)});
		p.restored();
		p.localStorage.setItem = () => {
			throw new Error('full');
		};
		await p.deviceLink.playAs(playerAddress(THEIRS));
		expect(get(p.deviceLink)).toMatchObject({failed: true, busy: false});
		expect(p.disconnect).not.toHaveBeenCalled();
		expect(p.reload).not.toHaveBeenCalled();
	});

	it('is off while an action runs, and while the player is made ready', async () => {
		const p = page({has: two, back: on(MINE)});
		p.restored();
		p.acting.set(true);
		expect(get(p.deviceLink).busy).toBe(true);
		await p.deviceLink.playAs(playerAddress(THEIRS));
		p.acting.set(false);
		p.auto.set({step: 'gas'});
		expect(get(p.deviceLink).busy).toBe(true);
		await p.deviceLink.playAs(playerAddress(THEIRS));
		expect(p.reload).not.toHaveBeenCalled();
		expect(p.localStorage.getItem(KEY)).toBe(MINE);
		p.auto.set({step: 'ready'});
		expect(get(p.deviceLink).busy).toBe(false);
	});

	it('brings that player in once the page is open again', async () => {
		const session = {'device-link:switched': '1'};
		const p = page({has: {[KEY]: THEIRS}, session});
		p.restored();
		p.deviceLink.start();
		await settle();
		expect(p.who()).toBe(playerAddress(THEIRS));
	});
});

describe('who a page comes back as', () => {
	it('is the player this browser has, never one whose place was taken', async () => {
		const p = page({has: {[KEY]: MINE}, back: on(THEIRS)});
		p.deviceLink.start();
		expect(p.disconnect).not.toHaveBeenCalled();
		p.restored();
		await settle();
		expect(p.disconnect).toHaveBeenCalledTimes(1);
		expect(p.who()).toBe(playerAddress(MINE));
	});

	it('is left alone when it is them, a wallet of their own, or nobody', async () => {
		for (const back of [on(MINE), on(THEIRS, 'MetaMask'), undefined]) {
			const p = page({has: {[KEY]: MINE}, back});
			p.deviceLink.start();
			p.restored();
			await settle();
			expect(p.disconnect).not.toHaveBeenCalled();
			expect(p.connect).not.toHaveBeenCalled();
		}
	});

	it('is the player this browser has, when the app asks for them', async () => {
		const mine = page({has: {[KEY]: MINE}});
		mine.restored();
		await mine.deviceLink.comeBack();
		expect(mine.who()).toBe(playerAddress(MINE));

		const taken = page({has: {[KEY]: MINE}, back: on(THEIRS)});
		taken.restored();
		await Promise.all([
			taken.deviceLink.comeBack(),
			taken.deviceLink.comeBack(),
		]);
		expect(taken.who()).toBe(playerAddress(MINE));
		expect(taken.disconnect).toHaveBeenCalledTimes(1);

		// never at the cost of a wallet of their own
		const own = page({has: {[KEY]: MINE}, back: on(THEIRS, 'MetaMask')});
		own.restored();
		await own.deviceLink.comeBack();
		expect(own.connect).not.toHaveBeenCalled();
		expect(own.disconnect).not.toHaveBeenCalled();

		const nobody = page({});
		nobody.restored();
		await nobody.deviceLink.comeBack();
		expect(nobody.connect).not.toHaveBeenCalled();
	});
});

it('asks about a link whose player the browser refuses to write', () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	const full = memory();
	full.setItem = () => {
		throw new Error('full');
	};
	const arrivals = {take: () => hashOf(THEIRS), onArrival: () => () => {}};
	expect(takeArrival(full, arrivals, OTHERS)).toEqual({
		kind: 'other',
		phrase: THEIRS,
	});
});

it('does nothing on the server', () => {
	const {subscribe} = writable<State>({step: 'Idle', loading: true});
	const onServer = createDeviceLink({
		browser: undefined,
		forget: () => {},
		page: () => PAGE,
		connection: {
			subscribe,
			isTargetStepReached: () => false,
		} as unknown as ChainConnection,
		autoAccount: {
			subscribe: writable<AutoAccountState>({step: 'idle'}).subscribe,
			connect: async () => {},
		},
		walletName: WALLET,
		arrivals: {take: () => undefined, onArrival: () => () => {}},
		arrived: undefined,
		othersKey: OTHERS,
		acting: writable(false),
	});
	expect(get(onServer)).toEqual({others: [], mine: false, busy: false});
});

describe('the link of the guest this browser has already', () => {
	const own = on(THEIRS, 'MetaMask');
	const opened = hashOf(MINE);

	it.each([true, false])(
		'brings them back where nobody is connected, if asked for (%s)',
		async (byRequest) => {
			const p = page({has: {[KEY]: MINE}, opened, byRequest});
			const stop = p.deviceLink.start();
			p.restored();
			await settle();
			expect(p.connect).toHaveBeenCalledTimes(byRequest ? 1 : 0);
			p.disconnect();
			p.paste(opened);
			await settle();
			expect(p.connect).toHaveBeenCalledTimes(byRequest ? 2 : 0);
			stop();
		},
	);

	it('asks a player signed in otherwise, and a no changes nothing', async () => {
		const p = page({has: {[KEY]: MINE}, opened, byRequest: true, back: own});
		const stop = p.deviceLink.start();
		p.restored();
		await settle();
		expect(get(p.deviceLink).asks).toBe('switch');
		p.deviceLink.dismiss();
		expect(p.localStorage.getItem(KEY)).toBe(MINE);
		expect(p.who()).toBe(playerAddress(THEIRS));
		p.paste(opened);
		await settle();
		await p.deviceLink.accept();
		expect(p.reload).toHaveBeenCalledTimes(1);
		expect(p.localStorage.getItem(KEY)).toBe(MINE);
		stop();
	});
});
