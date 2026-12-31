import {describe, it, expect, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import type {PublicClient} from 'viem';
import {ConnectionFailure} from '@etherplay/connect';
import type {ChainConnection} from '#lib/core/connection/types.js';
import {
	AutoAccountError,
	createAutoAccount,
	createOptionalFund,
	quietViews,
	withAutoAccount,
	type FundParams,
} from '#lib/core/auto-account/index.js';

const BURNER = '0x00000000000000000000000000000000000000aa';
const OTHER = '0x00000000000000000000000000000000000000bb';

type State = {
	step: string;
	loading?: boolean;
	account?: {address: string};
	wallet?: {status: string};
};

function world(
	options: {
		setup?: () => Promise<void>;
		targetStep?: string;
		at?: State;
		playersSignIn?: boolean;
		now?: () => number;
	} = {},
) {
	const targetStep = options.targetStep ?? 'WalletConnected';
	const state = writable<State>(options.at ?? {step: 'Idle', loading: false});
	const ensureConnected = vi.fn(async (...args: unknown[]) => {
		const named = args.find(
			(arg): arg is {address?: string} =>
				typeof arg === 'object' && arg !== null && 'type' in arg,
		);
		if (named)
			state.set({
				step: targetStep,
				account: {address: named.address ?? OTHER},
				wallet: {status: 'connected'},
			});
		return get(state);
	});
	const connect = vi.fn(async () => {});
	const connection = {
		subscribe: state.subscribe,
		targetStep,
		isTargetStepReached: (s: State) => s.step === targetStep,
		ensureConnected,
		connect,
	} as unknown as ChainConnection;
	const fund = vi.fn(async (_: FundParams) => {});
	const wallet = vi.fn(async () => ({
		name: 'Burner Wallet',
		address: BURNER as `0x${string}`,
	}));
	const auto = createAutoAccount({
		connection,
		publicClient: {getGasPrice: async () => 3n} as unknown as PublicClient,
		chainId: 31337,
		faucetApi: () => 'https://faucet.test',
		wallet,
		playersSignIn: options.playersSignIn,
		options: {gasPerAction: 100n, actions: 5n},
		setup: options.setup,
		fund: options.playersSignIn
			? createOptionalFund({fund, now: options.now})
			: fund,
	});
	return {state, connection, ensureConnected, connect, wallet, fund, auto};
}

describe('the automatic account', () => {
	it('connects the browser’s wallet by name, funds it, then does what the app needs', async () => {
		const seen: string[] = [];
		const w = world({setup: async () => void seen.push('setup done')});
		w.auto.subscribe(({step}) => {
			if (seen.at(-1) !== step) seen.push(step);
		});
		await w.auto.ensure();
		expect(w.ensureConnected).toHaveBeenCalledExactlyOnceWith(
			'WalletConnected',
			{type: 'wallet', name: 'Burner Wallet', address: BURNER},
		);
		// 100 gas at twice a price of 3, for five actions, one being needed
		expect(w.fund).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({address: BURNER, enough: 3000n, needed: 600n}),
		);
		expect(seen).toEqual([
			'idle',
			'account',
			'gas',
			'setup',
			'setup done',
			'ready',
		]);
	});

	it('does it once, however many ask at the same time and after', async () => {
		const w = world();
		await Promise.all([w.auto.ensure(), w.auto.ensure(), w.auto.connect()]);
		await w.auto.ensure();
		expect(w.ensureConnected).toHaveBeenCalledTimes(1);
		expect(w.fund).toHaveBeenCalledTimes(1);
	});

	it('leaves a player who is connected already with their own account', async () => {
		const w = world();
		w.state.set({
			step: 'WalletConnected',
			account: {address: OTHER},
			wallet: {status: 'connected'},
		});
		await w.auto.ensure();
		expect(w.ensureConnected).not.toHaveBeenCalled();
		expect(w.fund.mock.calls[0][0].address).toBe(OTHER);
	});

	it('waits for who was here last to be restored, and never takes their place', async () => {
		const w = world({at: {step: 'Idle', loading: true}});
		const ready = w.auto.ensure();
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(w.ensureConnected).not.toHaveBeenCalled();
		w.state.set({
			step: 'WalletConnected',
			account: {address: OTHER},
			wallet: {status: 'connected'},
		});
		await ready;
		expect(w.ensureConnected).not.toHaveBeenCalled();
		expect(w.fund.mock.calls[0][0].address).toBe(OTHER);
	});

	it('lets a player’s own wallet go on to sign in, where the app signs in', async () => {
		const w = world({
			targetStep: 'SignedIn',
			at: {
				step: 'WalletConnected',
				account: {address: OTHER},
				wallet: {status: 'connected'},
			},
		});
		w.ensureConnected.mockImplementationOnce(async () => {
			expect(get(w.auto.connecting)).toBe(false);
			w.state.set({
				step: 'SignedIn',
				account: {address: OTHER},
				wallet: {status: 'connected'},
			});
			return get(w.state);
		});
		await w.auto.ensure();
		expect(w.ensureConnected).toHaveBeenCalledExactlyOnceWith('SignedIn');
		expect(w.fund.mock.calls[0][0].address).toBe(OTHER);
	});

	it('signs in at once where the app signs in, and nowhere else', async () => {
		const w = world({targetStep: 'SignedIn'});
		await w.auto.ensure();
		expect(w.ensureConnected).toHaveBeenCalledExactlyOnceWith(
			'SignedIn',
			{type: 'wallet', name: 'Burner Wallet', address: BURNER},
			{requestSignatureRightAway: true},
		);
	});

	it.each([
		'MechanismToChoose',
		'WalletToChoose',
		'WaitingForWalletConnection',
		'ChooseWalletAccount',
		'PopupLaunched',
		'WaitingForSignature',
	])('waits for a player who is answering a wallet (%s)', async (step) => {
		const w = world({at: {step}});
		const ready = w.auto.ensure();
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(get(w.auto.connecting)).toBe(false);
		w.state.set({
			step: 'WalletConnected',
			account: {address: OTHER},
			wallet: {status: 'connected'},
		});
		await ready;
		expect(w.ensureConnected).not.toHaveBeenCalled();
		expect(w.fund.mock.calls[0][0].address).toBe(OTHER);
	});

	it('makes ready who a locked wallet comes back as', async () => {
		const w = world({
			at: {
				step: 'WalletConnected',
				account: {address: OTHER},
				wallet: {status: 'locked'},
			},
		});
		w.ensureConnected.mockImplementationOnce(async () => {
			w.state.set({
				step: 'WalletConnected',
				account: {address: BURNER},
				wallet: {status: 'connected'},
			});
			return get(w.state);
		});
		await w.auto.ensure();
		expect(w.fund.mock.calls.map(([p]) => p.address)).toEqual([BURNER]);
	});

	it('does so too for one that locked after it was made ready', async () => {
		const w = world();
		await w.auto.ensure();
		w.state.set({
			step: 'WalletConnected',
			account: {address: BURNER},
			wallet: {status: 'locked'},
		});
		w.ensureConnected.mockImplementationOnce(async () => {
			w.state.set({
				step: 'WalletConnected',
				account: {address: OTHER},
				wallet: {status: 'connected'},
			});
			return get(w.state);
		});
		await w.auto.ensure();
		expect(w.fund.mock.calls.map(([p]) => p.address)).toEqual([BURNER, OTHER]);
	});

	it('does not start again at every send for a player who signed in', async () => {
		const w = world({targetStep: 'SignedIn'});
		await w.auto.ensure();
		w.state.set({
			step: 'SignedIn',
			account: {address: BURNER},
			wallet: {status: 'locked'},
		});
		await w.auto.ensure();
		await w.auto.ensure();
		expect(w.fund).toHaveBeenCalledTimes(1);
	});

	it('does not fail the account a player has become for the one they left', async () => {
		const w = world();
		w.fund.mockImplementationOnce(async () => {
			w.state.set({
				step: 'WalletConnected',
				account: {address: OTHER},
				wallet: {status: 'connected'},
			});
			throw new AutoAccountError('nothing for the first');
		});
		await w.auto.ensure();
		expect(get(w.auto)).toEqual({step: 'ready'});
	});

	it('is not ready any more for a player who left', async () => {
		const w = world();
		await w.auto.ensure();
		w.state.set({step: 'Idle', loading: false});
		expect(get(w.auto).step).toBe('idle');
	});

	it('starts again for the account a player has become meanwhile', async () => {
		const setup = vi.fn(async () => {});
		const w = world({setup});
		w.fund.mockImplementationOnce(async () => {
			w.state.set({
				step: 'WalletConnected',
				account: {address: OTHER},
				wallet: {status: 'connected'},
			});
		});
		await w.auto.ensure();
		expect(w.fund.mock.calls.map(([p]) => p.address)).toEqual([BURNER, OTHER]);
		expect(setup).toHaveBeenCalledTimes(1);
	});

	it('stops for a player who disconnects meanwhile', async () => {
		const w = world();
		w.fund.mockImplementationOnce(async () => {
			w.state.set({step: 'Idle', loading: false});
		});
		await expect(w.auto.ensure()).rejects.toThrow('disconnected');
		expect(get(w.auto).step).toBe('idle');
	});

	it('refills one send after the other, and is ready again after both', async () => {
		const w = world();
		await w.auto.ensure();
		w.fund.mockClear();
		let running = 0;
		w.fund.mockImplementation(async () => {
			expect(++running).toBe(1);
			expect(get(w.auto).step).toBe('gas');
			await new Promise((resolve) => setTimeout(resolve, 2));
			running--;
		});
		await Promise.all([w.auto.refill(BURNER, 5n), w.auto.refill(BURNER, 6n)]);
		expect(w.fund).toHaveBeenCalledTimes(2);
		expect(get(w.auto)).toEqual({step: 'ready'});
	});

	it('says a refill that got nothing, and stays ready', async () => {
		const w = world();
		await w.auto.ensure();
		w.fund.mockRejectedValueOnce(new AutoAccountError('No more.'));
		await expect(w.auto.refill(BURNER, 5n)).rejects.toThrow('No more.');
		expect(get(w.auto)).toEqual({step: 'ready', error: 'No more.'});
		// and no longer once the player can go on
		await w.auto.ensure();
		expect(get(w.auto)).toEqual({step: 'ready'});
	});

	it('makes another account ready when the player changes', async () => {
		const w = world();
		await w.auto.ensure();
		w.state.set({
			step: 'WalletConnected',
			account: {address: OTHER},
			wallet: {status: 'connected'},
		});
		await w.auto.ensure();
		expect(w.fund.mock.calls.map(([p]) => p.address)).toEqual([BURNER, OTHER]);
	});

	it('says what went wrong, and starts again when asked again', async () => {
		const w = world();
		w.fund.mockRejectedValueOnce(new AutoAccountError('Try later.'));
		await expect(w.auto.ensure()).rejects.toThrow('Try later.');
		expect(get(w.auto)).toEqual({step: 'idle', error: 'Try later.'});
		w.fund.mockRejectedValueOnce(new Error('some internals'));
		await expect(w.auto.ensure()).rejects.toThrow();
		expect(get(w.auto).error).not.toContain('internals');
		await w.auto.ensure();
		expect(get(w.auto)).toEqual({step: 'ready'});
	});

	it('gets more for its own account only', async () => {
		const w = world();
		await w.auto.refill(BURNER, 50n);
		expect(w.fund).not.toHaveBeenCalled();
		await w.auto.connect();
		await w.auto.refill(OTHER, 50n);
		await w.auto.refill(undefined, 50n);
		expect(w.fund).not.toHaveBeenCalled();
		await w.auto.refill(BURNER, 50n);
		expect(w.fund).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({address: BURNER, enough: 50n, needed: 50n}),
		);
	});
});

describe('the connection with it', () => {
	it('makes the player ready before a send, without the call site saying so', async () => {
		const w = world();
		const connection = withAutoAccount(w.connection, w.auto);
		await connection.ensureConnected();
		expect(w.fund).toHaveBeenCalledTimes(1);
		expect(get(connection)).toMatchObject({
			account: {address: BURNER},
			wallet: {status: 'connected'},
		});
	});

	it('only connects from a Connect button: no gas is asked for', async () => {
		const w = world();
		await withAutoAccount(w.connection, w.auto).connect();
		expect(w.fund).not.toHaveBeenCalled();
		expect(w.connect).not.toHaveBeenCalled();
		expect(get(w.state).account?.address).toBe(BURNER);
	});

	it('leaves alone a call that names a wallet', async () => {
		const w = world();
		const connection = withAutoAccount(w.connection, w.auto);
		const metamask = {type: 'wallet', name: 'MetaMask'} as const;
		await connection.connect(metamask);
		expect(w.connect).toHaveBeenCalledExactlyOnceWith(metamask);
		await connection.ensureConnected('WalletConnected', metamask);
		expect(w.fund).not.toHaveBeenCalled();
		expect(get(w.state).account?.address).toBe(OTHER);
	});
});

describe('for players who sign in themselves', () => {
	const signedIn = (address: string) => ({
		step: 'SignedIn',
		account: {address},
		wallet: {status: 'connected'},
	});
	/** Nobody is signed in, and whoever is asked signs in as OTHER. */
	function theirs(options: Parameters<typeof world>[0] = {}) {
		const w = world({targetStep: 'SignedIn', playersSignIn: true, ...options});
		w.ensureConnected.mockImplementation(async () => {
			w.state.set(signedIn(OTHER));
			return get(w.state);
		});
		return {...w, app: withAutoAccount(w.connection, w.auto)};
	}
	const no = () => new AutoAccountError('No free gas.');

	it('opens the ordinary choice, naming no wallet, then gets their gas', async () => {
		const setup = vi.fn(async () => {});
		const w = theirs({setup});
		await w.app.ensureConnected();
		for (const call of w.ensureConnected.mock.calls) expect(call).toEqual([]);
		expect(w.wallet).not.toHaveBeenCalled();
		expect(get(w.auto.connecting)).toBe(false);
		expect(w.fund).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({address: OTHER, enough: 3000n, needed: 600n}),
		);
		expect(setup).toHaveBeenCalledTimes(1);
		expect(get(w.auto)).toEqual({step: 'ready'});
		expect(w.auto.givesAccount).toBe(false);
	});

	it('opens it from a Connect button too, and passes on what comes of it', async () => {
		const w = theirs();
		await w.app.connect();
		expect(w.connect).toHaveBeenCalledExactlyOnceWith();
		expect(w.ensureConnected).not.toHaveBeenCalled();
		w.connect.mockRejectedValueOnce(new Error('as it is'));
		await expect(w.app.connect()).rejects.toThrow('as it is');
		expect(get(w.auto)).toEqual({step: 'idle'});
	});

	it('does not open it again behind one that is open already and closed', async () => {
		const closed = new ConnectionFailure(
			'Connection cancelled',
			undefined,
			'cancelled',
		);
		const w = theirs({at: {step: 'MechanismToChoose'}});
		// the connection's own way: it waits for the one that is open
		w.ensureConnected.mockRejectedValueOnce(closed);
		await expect(w.app.ensureConnected()).rejects.toBe(closed);
		expect(w.ensureConnected).toHaveBeenCalledTimes(1);
	});

	it.each([
		new ConnectionFailure('Connection cancelled', undefined, 'cancelled'),
		new ConnectionFailure('no', {code: 4001}, 'wallet-rejected'),
	])('passes on a sign-in they closed, and says nothing of it', async (no) => {
		const w = theirs();
		w.ensureConnected.mockRejectedValueOnce(no);
		await expect(w.app.ensureConnected()).rejects.toBe(no);
		expect(get(w.auto)).toEqual({step: 'idle'});
		expect(w.fund).not.toHaveBeenCalled();
	});

	it('still says what went wrong after it', async () => {
		const w = theirs({
			setup: async () => {
				throw new AutoAccountError('No token.');
			},
		});
		await expect(w.app.ensureConnected()).rejects.toThrow('No token.');
		expect(get(w.auto)).toEqual({step: 'idle', error: 'No token.'});
	});

	it('lets them go on without gas, says why, and asks again at a later action', async () => {
		let now = 0;
		const setup = vi.fn(async () => {});
		const w = theirs({setup, now: () => now});
		w.fund.mockRejectedValue(no());
		await w.app.ensureConnected();
		expect(get(w.auto)).toEqual({step: 'ready', error: 'No free gas.'});
		// too soon: the account is looked at, and the faucet left alone
		await w.app.ensureConnected();
		expect(w.fund.mock.lastCall?.[0].tries).toBe(0);
		now += 5_000;
		await w.app.ensureConnected();
		expect(w.fund.mock.lastCall?.[0].tries).toBe(1);
		expect(get(w.auto)).toEqual({step: 'ready', error: 'No free gas.'});
		// what the app needs is not done again while nothing has changed
		expect(setup).toHaveBeenCalledTimes(1);
		now += 10_000;
		w.fund.mockResolvedValue(undefined);
		await w.app.ensureConnected();
		expect(setup).toHaveBeenCalledTimes(2);
		expect(get(w.auto)).toEqual({step: 'ready'});
		// and it is over
		const asked = w.fund.mock.calls.length;
		await w.app.ensureConnected();
		expect(w.fund).toHaveBeenCalledTimes(asked);
	});

	it.each([
		['leaves', {step: 'Idle', loading: false}],
		['becomes another', signedIn(BURNER)],
	])('says it of nobody else when the player %s', async (_, next) => {
		const w = theirs();
		w.fund.mockRejectedValue(no());
		await w.app.ensureConnected();
		w.state.set(next);
		expect(get(w.auto)).toEqual({step: 'idle'});
	});

	it.each([
		['leaves', {step: 'Idle', loading: false}],
		['becomes another', signedIn(BURNER)],
	])('nor what stopped them, when the player %s', async (_, next) => {
		const w = theirs({
			setup: async () => {
				throw new AutoAccountError('No token.');
			},
		});
		await w.app.ensureConnected().catch(() => {});
		expect(get(w.auto).error).toBe('No token.');
		w.state.set(next);
		expect(get(w.auto)).toEqual({step: 'idle'});
	});

	it('leaves a send that is short to the funds dialog', async () => {
		const w = theirs();
		await w.app.ensureConnected();
		w.fund.mockRejectedValue(no());
		await expect(w.auto.refill(OTHER, 5n)).resolves.toBeUndefined();
		expect(get(w.auto)).toEqual({step: 'ready', error: 'No free gas.'});
	});
});

describe('quietViews', () => {
	it('changes nothing without an automatic account', () => {
		const views = {};
		expect(quietViews(views, undefined)).toBe(views);
	});

	it('is silent only while connecting, never about a failure, and keeps the app’s own', () => {
		const own = (() => {}) as never;
		const connecting = writable(false);
		const views = quietViews({walletPrompt: own}, {connecting});
		expect(views.waitingForConnection).toMatchObject({shows: connecting});
		expect(views.walletPrompt).toBe(own);
		expect(views).not.toHaveProperty('failure');
		expect(views).not.toHaveProperty('networkSwitch');
	});
});
