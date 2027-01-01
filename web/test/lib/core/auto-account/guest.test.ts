import {describe, expect, it, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import type {PublicClient} from 'viem';
import type {ChainConnection} from '#lib/core/connection/types.js';
import {
	AutoAccountError,
	createAutoAccount,
	GUEST_WALLET,
	withGuestAskedFor,
	withAutoAccount,
	type FundParams,
} from '#lib/core/auto-account/index.js';

const GUEST = '0x00000000000000000000000000000000000000aa';
const OTHER = '0x00000000000000000000000000000000000000bb';

type State = {
	step: string;
	loading?: boolean;
	mechanism?: {type: string; name?: string};
	account?: {address: string};
	wallet?: {status: string};
	wallets: {info: {name: string}}[];
};
const wallets = (...names: string[]) =>
	[GUEST_WALLET, ...names].map((name) => ({info: {name}}));

function connectionOf(
	params: {
		targetStep?: string;
		walletOnly?: boolean;
		at?: Partial<State>;
	} = {},
) {
	const {targetStep = 'WalletConnected', walletOnly = true} = params;
	const state = writable<State>({
		step: 'Idle',
		loading: false,
		wallets: wallets(),
		...params.at,
	});
	const on = (name: string, address: string) =>
		state.update(({wallets}) => ({
			step: targetStep,
			mechanism: {type: 'wallet', name},
			account: {address},
			wallet: {status: 'connected'},
			wallets,
		}));
	const connect = vi.fn(async (...args: unknown[]) => {
		const [named] = args as [{name?: string; address?: string}?];
		if (named?.name) on(named.name, named.address ?? OTHER);
	});
	const ensureConnected = vi.fn(async (..._: unknown[]) => get(state));
	const back = vi.fn();
	const disconnect = vi.fn(() =>
		state.update(({wallets}) => ({step: 'Idle', loading: false, wallets})),
	);
	const connection = {
		subscribe: state.subscribe,
		targetStep,
		walletOnly,
		isTargetStepReached: (s: State) => s.step === targetStep,
		connect,
		ensureConnected,
		back,
		disconnect,
	} as unknown as ChainConnection;
	return {state, on, connect, ensureConnected, back, disconnect, connection};
}

describe('a connection whose guest is asked for', () => {
	type Calls = {
		connect(...args: unknown[]): Promise<unknown>;
		ensureConnected(...args: unknown[]): Promise<unknown>;
	};
	const wrap = (
		params: Parameters<typeof connectionOf>[0] = {},
		offered = true,
	) => {
		const w = connectionOf(params);
		const app = withGuestAskedFor(w.connection, () => offered);
		return {...w, app: app as unknown as Calls};
	};

	it.each([true, false])(
		'opens the choice when the guest’s is the only wallet (offered: %s)',
		async (offered) => {
			for (const args of [[], [{type: 'wallet'}]]) {
				const w = wrap({}, offered);
				await w.app.connect(...args);
				expect(w.back).toHaveBeenCalledExactlyOnceWith('MechanismToChoose');
				expect(w.connect).not.toHaveBeenCalled();
			}
			const w = wrap({}, offered);
			await w.app.ensureConnected();
			expect(w.back).toHaveBeenCalledTimes(1);
			// waited for by the connection, which leaves an open choice alone
			expect(w.ensureConnected).toHaveBeenCalledExactlyOnceWith();
		},
	);

	it('opens it beside one wallet where a guest is offered', async () => {
		const w = wrap({at: {wallets: wallets('One')}});
		await w.app.connect();
		await w.app.ensureConnected();
		expect(w.connect).toHaveBeenCalledExactlyOnceWith();
		expect(w.ensureConnected).toHaveBeenCalledExactlyOnceWith();
		expect(w.back).not.toHaveBeenCalled();
	});

	it('goes straight to that wallet where none is, as without guests', async () => {
		const w = wrap({at: {wallets: wallets('One')}}, false);
		const one = {type: 'wallet', name: 'One'};
		const options = {doNotStoreLocally: true};
		await w.app.connect();
		await w.app.connect({type: 'wallet'}, options);
		expect(w.connect.mock.calls).toEqual([
			[one, undefined],
			[one, options],
		]);
		const step = 'WalletConnected';
		const idle = () =>
			w.state.set({step: 'Idle', loading: false, wallets: wallets('One')});
		for (const args of [[], [options], [step, undefined, options]]) {
			idle();
			await w.app.ensureConnected(...args);
		}
		expect(w.ensureConnected.mock.calls).toEqual([
			[step, one, undefined],
			[step, one, options],
			[step, one, options],
		]);
	});

	it('has the guest leave before somebody else is asked for, and only then', async () => {
		const named = {type: 'wallet', name: 'One'};
		const guest = {type: 'wallet', name: GUEST_WALLET};
		const gone = async (
			call: 'connect' | 'ensureConnected',
			...args: unknown[]
		) => {
			const w = wrap({at: {wallets: wallets('One')}});
			w.on(GUEST_WALLET, GUEST);
			await w.app[call](...args);
			return w.disconnect.mock.calls.length;
		};
		expect(await gone('connect')).toBe(1);
		expect(await gone('connect', named)).toBe(1);
		expect(await gone('connect', {type: 'email'})).toBe(1);
		expect(await gone('ensureConnected', named)).toBe(1);
		// whichever wallet that is, or a list of them
		expect(await gone('connect', {type: 'wallet'})).toBe(1);
		expect(await gone('connect', guest)).toBe(0);
		expect(await gone('ensureConnected')).toBe(0);
		expect(
			await gone('ensureConnected', {type: 'wallet', address: GUEST}),
		).toBe(0);
	});

	it('has them leave too when they were still coming back', async () => {
		const w = wrap({at: {loading: true, wallets: wallets('One')}});
		const asked = w.app.connect({type: 'wallet', name: 'One'});
		w.on(GUEST_WALLET, GUEST);
		await asked;
		expect(w.disconnect).toHaveBeenCalledTimes(1);
		expect(w.connect).toHaveBeenCalledTimes(1);
	});

	it('leaves every other call as it is', async () => {
		const named = {type: 'wallet', name: 'Two', address: OTHER};
		const w = wrap();
		await w.app.connect(named);
		await w.app.ensureConnected('WalletConnected', named);
		expect(w.connect).toHaveBeenCalledExactlyOnceWith(named);
		expect(w.ensureConnected).toHaveBeenCalledExactlyOnceWith(
			'WalletConnected',
			named,
		);
		// with email on offer a bare call opens the choice by itself
		const hosted = wrap({targetStep: 'SignedIn', walletOnly: false});
		await hosted.app.connect();
		await hosted.app.ensureConnected();
		expect(hosted.connect).toHaveBeenCalledExactlyOnceWith();
		expect(hosted.back).not.toHaveBeenCalled();
	});

	it('waits for who was here last, and asks nothing when they are back', async () => {
		const w = wrap({at: {loading: true}});
		const asked = [w.app.connect(), w.app.ensureConnected()];
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(w.back).not.toHaveBeenCalled();
		w.on(GUEST_WALLET, GUEST);
		await Promise.all(asked);
		expect(w.back).not.toHaveBeenCalled();
		expect(w.connect).not.toHaveBeenCalled();
	});
});

describe('a guest made ready', () => {
	const no = () => new AutoAccountError('No free gas.');

	function world(params: Parameters<typeof connectionOf>[0] = {}) {
		const w = connectionOf(params);
		const fund = vi.fn(async (_: FundParams): Promise<void> => {});
		const wallet = vi.fn(async () => ({
			name: GUEST_WALLET,
			address: GUEST as `0x${string}`,
		}));
		const auto = createAutoAccount({
			connection: w.connection,
			publicClient: {getGasPrice: async () => 3n} as unknown as PublicClient,
			chainId: 31337,
			faucetApi: () => 'https://faucet.test',
			wallet,
			playersSignIn: true,
			guests: {offer: () => ({known: false})},
			fund,
		});
		return {
			...w,
			fund,
			wallet,
			auto,
			app: withAutoAccount(w.connection, auto),
		};
	}

	it('connects by name, is a guest, and gets gas with no action waited for', async () => {
		const w = world();
		const said: boolean[] = [];
		w.auto.guest!.connecting.subscribe((now) => said.push(now));
		expect(get(w.auto.isGuest)).toBe(false);
		await Promise.all([w.auto.guest!.play(), w.auto.guest!.play()]);
		expect(w.connect).toHaveBeenCalledExactlyOnceWith({
			type: 'wallet',
			name: GUEST_WALLET,
			address: GUEST,
		});
		expect(said).toEqual([false, true, false]);
		expect(get(w.auto.isGuest)).toBe(true);
		await vi.waitFor(() => expect(get(w.auto)).toEqual({step: 'ready'}));
		expect(w.fund.mock.calls.map(([asked]) => asked.address)).toEqual([GUEST]);
	});

	it('leaves their place to a player who was still coming back', async () => {
		const w = world({at: {loading: true}});
		const pressed = w.auto.guest!.play();
		w.on('MetaMask', OTHER);
		await pressed;
		expect(w.connect).not.toHaveBeenCalled();
		expect(get(w.auto.isGuest)).toBe(false);
	});

	it('signs at once where the app signs in, and the sign-in is kept', async () => {
		const w = world({targetStep: 'SignedIn'});
		await w.auto.guest!.play();
		expect(w.connect.mock.calls[0][1]).toEqual({
			requestSignatureRightAway: true,
			doNotStoreLocally: false,
		});
	});

	it('is never asked for by an action, nor is a player who signed in a guest', async () => {
		const w = world();
		w.ensureConnected.mockImplementation(async () => {
			if (get(w.state).step === 'Idle') w.on('MetaMask', OTHER);
			return get(w.state);
		});
		await w.app.ensureConnected();
		expect(w.wallet).not.toHaveBeenCalled();
		expect(get(w.auto.isGuest)).toBe(false);
		expect(w.fund.mock.calls[0][0].address).toBe(OTHER);
	});

	it('says a refusal without throwing it at the button, and an action is stopped by it', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const w = world();
		w.fund.mockRejectedValue(no());
		await w.auto.guest!.play();
		await vi.waitFor(() =>
			expect(get(w.auto)).toEqual({step: 'idle', error: 'No free gas.'}),
		);
		await expect(w.app.ensureConnected()).rejects.toThrow('No free gas.');
		w.fund.mockResolvedValue(undefined);
		await w.app.ensureConnected();
		expect(get(w.auto)).toEqual({step: 'ready'});
		warn.mockRestore();
	});

	it('is stopped by a faucet that gives nothing, which stops nobody else', async () => {
		vi.useFakeTimers();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('Failed to fetch');
		});
		try {
			const made = (name: string, address: string) => {
				const w = connectionOf();
				w.on(name, address);
				const auto = createAutoAccount({
					connection: w.connection,
					publicClient: {
						getGasPrice: async () => 3n,
						getBalance: async () => 0n,
					} as unknown as PublicClient,
					chainId: 31337,
					faucetApi: () => 'https://faucet.test',
					wallet: vi.fn(),
					playersSignIn: true,
					guests: {offer: () => ({known: true})},
				});
				const outcome = auto.ensure().then(
					() => 'went on',
					() => 'stopped',
				);
				return {auto, outcome};
			};
			const guest = made(GUEST_WALLET, GUEST);
			const other = made('MetaMask', OTHER);
			await vi.advanceTimersByTimeAsync(60_000);
			expect(await guest.outcome).toBe('stopped');
			expect(await other.outcome).toBe('went on');
			expect(get(other.auto)).toMatchObject({
				step: 'ready',
				error: expect.any(String),
			});
		} finally {
			vi.unstubAllGlobals();
			vi.restoreAllMocks();
			vi.useRealTimers();
		}
	});

	it('leaves it to the connection to say that they did not connect', async () => {
		const w = world();
		w.connect.mockImplementation(async () => {});
		await w.auto.guest!.play();
		expect(get(w.auto)).toEqual({step: 'idle'});
		expect(w.fund).not.toHaveBeenCalled();
	});
});
