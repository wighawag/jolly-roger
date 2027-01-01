import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {get, writable} from 'svelte/store';
import type {PublicClient} from 'viem';
import type {ChainConnection} from '#lib/core/connection/types.js';
import {
	createPlayKey,
	keepingGivenAccount,
	type PlayKeyDeps,
} from '#lib/ui/delegation/play-key.js';
import {
	AutoAccountError,
	createAutoAccount,
	type FundParams,
} from '#lib/core/auto-account/index.js';

const OWNER = '0x00000000000000000000000000000000000000aa';
const KEY = '0x00000000000000000000000000000000000000bb';
const REGISTRY = '0x00000000000000000000000000000000000000cc';

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

function world(
	options: {
		own?: boolean;
		owner?: bigint;
		key?: bigint;
		allowed?: boolean;
		withdrawn?: boolean;
		playersSignIn?: boolean;
		guest?: boolean;
		now?: () => number;
	} = {},
) {
	const balances: Record<string, bigint> = {
		[OWNER]: options.owner ?? 0n,
		[KEY]: options.key ?? 0n,
	};
	const status = {
		allowed: options.allowed ?? false,
		withdrawn: options.withdrawn ?? false,
	};
	const getDelegation = vi.fn(async () => ({
		delegate: KEY,
		contract: REGISTRY,
		chainId: 31337,
		signature: '0x5166',
		deadline: 0,
	}));
	const wallet = {
		info: {name: 'A Wallet', autoApproves: !options.own},
	};
	const at = (address: string) => ({
		step: 'SignedIn',
		account: {address, signer: {address: KEY}},
		mechanism: {type: 'wallet', name: 'A Wallet'},
		wallet: {status: 'connected', accounts: [OWNER], info: wallet.info},
		wallets: [wallet],
	});
	const state = writable(at(OWNER));
	const connection = {
		subscribe: state.subscribe,
		getDelegation,
		targetStep: 'SignedIn',
		isTargetStepReached: (at: {step: string}) => at.step === 'SignedIn',
		ensureConnected: async () => get(state),
	} as unknown as ChainConnection;
	const write = (from: string) =>
		vi.fn(async (request: {functionName: string; value: bigint}) => {
			balances[from] -= request.value;
			balances[KEY] += request.value;
			status.allowed = true;
			status.withdrawn = false;
			return '0x1';
		});
	const byAccount = write(OWNER);
	const byKey = write(KEY);
	const executor = (address: string, writeContract: unknown) =>
		writable({
			status: 'ready',
			address,
			account: address,
			client: {writeContract},
		});
	const deps = {
		delegation: {
			...writable({step: 'Loaded', ...status}),
			registry: {chainId: 31337, address: REGISTRY, abi: []},
			update: async () => ({step: 'Loaded', ...status}),
		},
		accountExecutor: executor(OWNER, byAccount),
		signerExecutor: executor(KEY, byKey),
	} as unknown as PlayKeyDeps;
	const fund = vi.fn(async (params: FundParams) => {
		if (balances[params.address] < params.enough)
			balances[params.address] = params.enough;
	});
	const publicClient = {
		getBalance: async ({address}: {address: string}) => balances[address],
		getGasPrice: async () => 1n,
		waitForTransactionReceipt: async () => ({status: 'success'}),
	} as unknown as PublicClient;
	const playKey = createPlayKey({
		connection,
		publicClient,
		chain: {id: 31337},
		faucetApi: () => 'https://faucet.test',
		playersSignIn: options.playersSignIn,
		isGuest: () => !!options.guest,
		deps: () => deps,
		fundAccount: fund,
		now: options.now,
	});
	/** As the context puts the two together. */
	const auto = createAutoAccount({
		connection,
		publicClient,
		chainId: 31337,
		faucetApi: () => 'https://faucet.test',
		wallet: async () => ({name: 'Burner Wallet', address: OWNER}),
		playersSignIn: options.playersSignIn,
		// 100 at twice a price of 1, 5 of it being needed
		options: {gasPerAction: 5n, actions: 10n},
		fund: playKey.fund,
		setup: playKey.authorise,
	});
	const ready = async () => {
		await playKey.fund({
			publicClient,
			faucetApi: 'https://faucet.test',
			chainId: 31337,
			address: OWNER,
			enough: 100n,
			needed: 5n,
		});
		await playKey.authorise();
	};
	return {
		deps,
		become: (address: string) => state.set(at(address)),
		balances,
		status,
		getDelegation,
		byAccount,
		byKey,
		fund,
		playKey,
		auto,
		ready,
	};
}

describe('the key of an account the player was given', () => {
	it('is registered by that account with half of one claim', async () => {
		const w = world();
		await w.ready();
		expect(w.fund).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({address: OWNER, enough: 200n, needed: 10n}),
		);
		expect(w.byAccount).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				functionName: 'registerDelegate',
				args: [KEY, KEY],
				value: 100n,
			}),
		);
		expect(w.balances).toEqual({[OWNER]: 100n, [KEY]: 100n});
		expect(w.getDelegation).not.toHaveBeenCalled();
	});

	it('sends nothing when the key is registered and has gas', async () => {
		const w = world({allowed: true, owner: 100n, key: 60n});
		await w.ready();
		expect(w.fund.mock.calls[0][0]).toMatchObject({enough: 100n});
		expect(w.byAccount).not.toHaveBeenCalled();
	});

	it('shares again when the key runs low, but not the last of it', async () => {
		const low = world({allowed: true, owner: 200n, key: 10n});
		await low.ready();
		expect(low.byAccount).toHaveBeenCalledTimes(1);
		const poor = world({allowed: true, owner: 8n, key: 10n});
		poor.fund.mockImplementation(async () => {});
		await poor.ready();
		expect(poor.byAccount).not.toHaveBeenCalled();
	});

	it('never stops a player who can play, though the account is empty', async () => {
		const w = world({allowed: true, owner: 0n, key: 60n});
		// a faucet that gives nothing: `fundAccount` throws below `needed` only
		w.fund.mockImplementation(async ({needed}) => {
			if (needed > 0n) throw new Error('once a day');
		});
		await expect(w.ready()).resolves.toBeUndefined();
	});

	it('gives the key no more than it needs of a rich account', async () => {
		const w = world({owner: 10_000n});
		await w.ready();
		expect(w.balances).toEqual({[OWNER]: 9_900n, [KEY]: 100n});
	});

	it('leaves alone a key its player took back', async () => {
		const w = world({withdrawn: true});
		await w.ready();
		expect(w.byAccount).not.toHaveBeenCalled();
	});

	it('sends nothing for a player who became another meanwhile', async () => {
		const w = world();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const update = w.deps.delegation.update;
		w.deps.delegation.update = async () => {
			const state = await update();
			w.become('0x00000000000000000000000000000000000000dd');
			return state;
		};
		await w.playKey.authorise().catch(() => {});
		expect(w.byAccount).not.toHaveBeenCalled();
		expect(w.byKey).not.toHaveBeenCalled();
	});

	it('says so when the registration fails', async () => {
		const w = world();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		w.byAccount.mockRejectedValueOnce(new Error('reverted'));
		await expect(w.ready()).rejects.toThrow('could not be made ready');
	});
});

describe('the key of a player who signed in with their own account', () => {
	it('is filled, not the account, and registers itself with their signature', async () => {
		const w = world({own: true});
		await w.ready();
		expect(w.fund).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({address: KEY, enough: 100n}),
		);
		expect(w.byAccount).not.toHaveBeenCalled();
		expect(w.byKey).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				functionName: 'registerDelegateViaSignature',
				args: [OWNER, KEY, 0n, '0x5166'],
				value: 0n,
			}),
		);
	});

	it('is not asked for a signature once it is done', async () => {
		const w = world({own: true, allowed: true});
		await w.ready();
		expect(w.getDelegation).not.toHaveBeenCalled();
	});

	it('is left to the ordinary flow when it was taken back, or none is to be had', async () => {
		const withdrawn = world({own: true, withdrawn: true});
		await withdrawn.ready();
		expect(withdrawn.getDelegation).not.toHaveBeenCalled();
		const none = world({own: true});
		none.getDelegation.mockRejectedValueOnce(new Error('nothing saved'));
		await none.ready();
		expect(none.byKey).not.toHaveBeenCalled();
	});

	it('is left to it when the faucet gives nothing, and no signature is asked for', async () => {
		const w = world({own: true});
		w.fund.mockRejectedValue(new AutoAccountError('nothing'));
		await expect(w.ready()).resolves.toBeUndefined();
		expect(w.getDelegation).not.toHaveBeenCalled();
		// and a send that is short gets the funds dialog, not an error
		await expect(w.playKey.refill(KEY, 7n)).resolves.toBeUndefined();
	});

	it('is left to it too when the contract refuses the signature', async () => {
		const w = world({own: true});
		vi.spyOn(console, 'error').mockImplementation(() => {});
		w.byKey.mockRejectedValueOnce(new Error('InvalidSignature'));
		await expect(w.ready()).resolves.toBeUndefined();
	});

	it('has the faucet asked again by a later action, and is registered then', async () => {
		let now = 0;
		const w = world({own: true, now: () => now});
		w.fund.mockRejectedValueOnce(new AutoAccountError('No free gas.'));
		await w.auto.ensure();
		// they may go on, and the page can say why it will not be for free
		expect(get(w.auto)).toEqual({step: 'ready', error: 'No free gas.'});
		expect(w.getDelegation).not.toHaveBeenCalled();
		now += 5_000;
		await w.auto.ensure();
		expect(w.fund).toHaveBeenCalledTimes(2);
		expect(w.fund.mock.lastCall?.[0].tries).toBe(1);
		expect(w.byKey).toHaveBeenCalledTimes(1);
		expect(get(w.auto)).toEqual({step: 'ready'});
		await w.auto.ensure();
		expect(w.fund).toHaveBeenCalledTimes(2);
	});

	it('leaves the faucet alone when the send that was refused is checked at once', async () => {
		const w = world({own: true, now: () => 0});
		w.fund.mockRejectedValue(new AutoAccountError('No free gas.'));
		await w.auto.ensure();
		await w.playKey.refill(KEY, 7n);
		expect(w.fund.mock.calls.map(([p]) => p.tries)).toEqual([undefined, 0]);
	});

	it('goes on once they have paid for it themselves, whatever the faucet says', async () => {
		const w = world({own: true, now: () => 0});
		w.fund.mockImplementation(async ({address, needed}) => {
			if (w.balances[address] < needed) throw new AutoAccountError('no');
		});
		await w.auto.ensure();
		w.balances[KEY] = 50n;
		w.status.allowed = true;
		await w.auto.ensure();
		expect(get(w.auto)).toEqual({step: 'ready'});
		expect(w.getDelegation).not.toHaveBeenCalled();
	});

	it('is what a burner wallet is too, for players who sign in themselves', async () => {
		const w = world({playersSignIn: true});
		await w.auto.ensure();
		expect(w.fund.mock.calls.map(([p]) => p.address)).toEqual([KEY]);
		expect(w.byAccount).not.toHaveBeenCalled();
		expect(w.byKey).toHaveBeenCalledTimes(1);
		w.fund.mockClear();
		await w.playKey.refill(OWNER, 5000n);
		expect(w.fund).not.toHaveBeenCalled();
	});

	it('is not what a guest of theirs is, who is made ready as one given their account', async () => {
		const w = world({playersSignIn: true, guest: true});
		await w.ready();
		expect(w.getDelegation).not.toHaveBeenCalled();
		expect(w.fund.mock.calls.map(([asked]) => asked.address)).toEqual([OWNER]);
		expect(w.byAccount).toHaveBeenCalledTimes(1);
		expect(w.byKey).not.toHaveBeenCalled();
		expect(w.status.allowed).toBe(true);
		// and is told when there is no gas to be had
		const dry = world({playersSignIn: true, guest: true});
		dry.fund.mockRejectedValue(new AutoAccountError('None.'));
		await expect(dry.ready()).rejects.toThrow('None.');
	});

	it('stops at a no', async () => {
		const w = world({own: true});
		w.getDelegation.mockRejectedValueOnce(
			Object.assign(new Error('User rejected the request.'), {code: 4001}),
		);
		await expect(w.ready()).rejects.toThrow('rejected');
	});
});

describe('refill', () => {
	it('shares what the given account holds first, and asks the faucet after', async () => {
		const rich = world({allowed: true, owner: 1000n});
		await rich.playKey.refill(KEY, 7n);
		expect(rich.balances).toEqual({[OWNER]: 993n, [KEY]: 7n});
		expect(rich.fund).not.toHaveBeenCalled();
		const poor = world({allowed: true, owner: 4n});
		await poor.playKey.refill(KEY, 7n);
		expect(poor.byAccount).not.toHaveBeenCalled();
		expect(poor.fund).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({address: KEY, needed: 7n}),
		);
	});

	it('shares once for two sends that are short together', async () => {
		const w = world({allowed: true, owner: 1000n});
		await Promise.all([w.playKey.refill(KEY, 7n), w.playKey.refill(KEY, 6n)]);
		expect(w.byAccount).toHaveBeenCalledTimes(1);
	});

	it('counts what the key holds already', async () => {
		const w = world({allowed: true, owner: 150n, key: 90n});
		await w.playKey.refill(KEY, 100n);
		expect(w.byAccount).toHaveBeenCalledTimes(1);
		expect(w.fund).not.toHaveBeenCalled();
	});

	it('says so for a given account that gets nothing', async () => {
		const w = world({allowed: true});
		w.fund.mockRejectedValue(new AutoAccountError('nothing'));
		await expect(w.playKey.refill(KEY, 7n)).rejects.toThrow('nothing');
	});

	it('fills the given account for what it sends, and changes nothing else', async () => {
		const w = world();
		await w.ready();
		w.fund.mockClear();
		await w.playKey.refill(OWNER, 5000n);
		expect(w.fund).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({address: OWNER, enough: 5000n, needed: 5000n}),
		);
	});

	it('fills the key of a player’s own account, and never that account', async () => {
		const w = world({own: true, allowed: true, owner: 1000n});
		await w.playKey.refill(OWNER, 7n);
		await w.playKey.refill('0x00000000000000000000000000000000000000dd', 7n);
		await w.playKey.refill(undefined, 7n);
		expect(w.fund).not.toHaveBeenCalled();
		await w.playKey.refill(KEY, 7n);
		expect(w.byAccount).not.toHaveBeenCalled();
		expect(w.fund.mock.calls.map(([p]) => p.address)).toEqual([KEY]);
	});
});

describe('keepingGivenAccount', () => {
	it('keeps the sign-in of the browser’s account, and of no other call', async () => {
		const ensureConnected = vi.fn(async () => {});
		const connection = keepingGivenAccount({
			...writable({step: 'Idle'}),
			ensureConnected,
		} as unknown as ChainConnection);
		expect(get(connection)).toEqual({step: 'Idle'});
		const call = connection.ensureConnected as (
			...args: unknown[]
		) => Promise<unknown>;
		await call('SignedIn', {type: 'wallet'}, {requestSignatureRightAway: true});
		expect(ensureConnected).toHaveBeenLastCalledWith(
			'SignedIn',
			{type: 'wallet'},
			{requestSignatureRightAway: true, doNotStoreLocally: false},
		);
		await call('SignedIn');
		expect(ensureConnected).toHaveBeenLastCalledWith('SignedIn');
	});
});
