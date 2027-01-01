import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import type {PublicClient} from 'viem';
import {
	AutoAccountError,
	createOptionalFund,
	fundAccount,
	type FundParams,
} from '#lib/core/auto-account/fund.js';
import {FaucetApiError} from '#lib/core/ui/faucet/faucet-actions.js';

const ADDRESS = '0x00000000000000000000000000000000000000aa';

beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/** An account, and a faucet whose answers are given one by one. */
function world(held: bigint, answers: (Error | bigint)[] = []) {
	const balance = {value: held};
	const getBalance = vi.fn(async () => balance.value);
	const claim = vi.fn(async () => {
		const answer = answers.shift();
		if (answer === undefined) throw new Error('nothing left');
		if (answer instanceof Error) throw answer;
		balance.value += answer;
		return '0x1' as const;
	});
	const wait = vi.fn(async (_ms: number) => {});
	return {
		balance,
		getBalance,
		claim,
		wait,
		run: (enough: bigint, needed: bigint) =>
			fundAccount({
				publicClient: {getBalance} as unknown as PublicClient,
				faucetApi: 'https://faucet.test',
				chainId: 31337,
				address: ADDRESS,
				enough,
				needed,
				claim,
				wait,
			}),
	};
}

describe('fundAccount', () => {
	it('asks nothing for an account that holds enough', async () => {
		const w = world(100n);
		await w.run(100n, 10n);
		expect(w.claim).not.toHaveBeenCalled();
	});

	it('asks for the account, on its chain, when it holds too little', async () => {
		const w = world(0n, [100n]);
		await w.run(100n, 10n);
		expect(w.claim).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				address: ADDRESS,
				chainId: 31337,
				apiBase: 'https://faucet.test',
			}),
		);
	});

	it('asks again a faucet that is busy', async () => {
		const w = world(0n, [new Error('busy'), new Error('busy'), 100n]);
		await w.run(100n, 10n);
		expect(w.claim).toHaveBeenCalledTimes(3);
	});

	it('gives up on a faucet that says no, in words for the player', async () => {
		const w = world(
			0n,
			Array.from({length: 9}, () => new Error('no')),
		);
		await expect(w.run(100n, 10n)).rejects.toThrow(AutoAccountError);
		expect(w.claim).toHaveBeenCalledTimes(5);
	});

	it('does not keep a player waiting for a faucet that cannot be reached', async () => {
		const unreachable = () => new TypeError('Failed to fetch');
		const w = world(0n, [unreachable(), unreachable(), 100n]);
		await expect(w.run(100n, 10n)).rejects.toThrow(AutoAccountError);
		expect(w.claim).toHaveBeenCalledTimes(2);
	});

	it('lets a player go on who has what this needs, though the faucet says no', async () => {
		const w = world(
			10n,
			Array.from({length: 9}, () => new Error('once a day')),
		);
		await expect(w.run(100n, 10n)).resolves.toBeUndefined();
	});

	it('asks once, and waits for nothing, when there is enough for now', async () => {
		const w = world(
			10n,
			Array.from({length: 9}, () => new Error('once a day')),
		);
		await w.run(100n, 10n);
		expect(w.claim).toHaveBeenCalledTimes(1);
		expect(w.wait).not.toHaveBeenCalled();
	});

	it('sees money that came though the claim failed, or by another tab', async () => {
		const w = world(0n);
		w.claim.mockImplementationOnce(async () => {
			w.balance.value = 50n;
			throw new Error('timed out waiting for the receipt');
		});
		await expect(w.run(100n, 10n)).resolves.toBeUndefined();
		expect(w.claim).toHaveBeenCalledTimes(1);
	});

	it('waits for a node that lags to show the money', async () => {
		const w = world(0n, [100n]);
		// what the chain says before the claim, then twice the old balance
		w.getBalance
			.mockResolvedValueOnce(0n)
			.mockResolvedValueOnce(0n)
			.mockResolvedValueOnce(0n);
		await w.run(100n, 10n);
		expect(w.getBalance).toHaveBeenCalledTimes(4);
	});
});

describe('createOptionalFund', () => {
	const DAY = 86_400;
	/** With a clock, and a faucet that says no in one way, always. */
	function optional(held: bigint, answer: () => Error) {
		const w = world(held);
		w.claim.mockImplementation(async () => {
			throw answer();
		});
		const clock = {now: 0};
		const fund = createOptionalFund({now: () => clock.now});
		const ask = (address: `0x${string}` = ADDRESS) =>
			fund({
				publicClient: {getBalance: w.getBalance} as unknown as PublicClient,
				faucetApi: 'https://faucet.test',
				chainId: 31337,
				address,
				enough: 100n,
				needed: 10n,
				refusal: 'No gas.',
				claim: w.claim,
				wait: w.wait,
			} satisfies FundParams);
		return {...w, clock, ask};
	}

	it('hands back a refusal, in the words asked for', async () => {
		const w = optional(0n, () => new Error('busy'));
		expect(await w.ask()).toMatchObject({
			name: 'AutoAccountError',
			message: 'No gas.',
		});
		expect(w.claim).toHaveBeenCalledTimes(5);
	});

	it('asks again once each time, further and further apart', async () => {
		const w = optional(0n, () => new Error('busy'));
		await w.ask();
		w.claim.mockClear();
		// every second for ten minutes, as a game would
		for (let s = 1; s <= 600; s++) {
			w.clock.now = s * 1000;
			expect(await w.ask()).toBeInstanceOf(AutoAccountError);
		}
		// after 5, 10, 20, 40, 80 and 160 seconds
		expect(w.claim).toHaveBeenCalledTimes(6);
	});

	it('leaves a faucet that said when alone until then', async () => {
		const w = optional(0n, () => new FaucetApiError('once a day', DAY));
		await w.ask();
		expect(w.claim).toHaveBeenCalledTimes(1);
		expect(w.wait).not.toHaveBeenCalled();
		w.claim.mockClear();
		w.clock.now = (DAY - 1) * 1000;
		await w.ask();
		expect(w.claim).not.toHaveBeenCalled();
		w.clock.now = DAY * 1000;
		await w.ask();
		expect(w.claim).toHaveBeenCalledTimes(1);
	});

	it('sees an account filled in another way meanwhile', async () => {
		const w = optional(0n, () => new FaucetApiError('once a day', DAY));
		await w.ask();
		w.balance.value = 10n;
		expect(await w.ask()).toBeUndefined();
	});

	it('asks a faucet that cannot be reached once too', async () => {
		const w = optional(0n, () => new TypeError('Failed to fetch'));
		await w.ask();
		expect(w.claim).toHaveBeenCalledTimes(2);
		w.clock.now = 5_000;
		await w.ask();
		expect(w.claim).toHaveBeenCalledTimes(3);
	});

	it('remembers it for an account that could go on, and runs short later', async () => {
		const w = optional(10n, () => new FaucetApiError('once a day', DAY));
		expect(await w.ask()).toBeUndefined();
		w.balance.value = 0n;
		expect(await w.ask()).toBeInstanceOf(AutoAccountError);
		expect(w.claim).toHaveBeenCalledTimes(1);
	});

	it('waits as ever for one that is only busy for a moment', async () => {
		const w = optional(0n, () => new FaucetApiError('busy', 10));
		await w.ask();
		expect(w.claim).toHaveBeenCalledTimes(5);
	});

	it('does not hold a later action up for a faucet that never answers', async () => {
		const w = optional(0n, () => new Error('busy'));
		await w.ask();
		w.clock.now = 5_000;
		w.claim.mockImplementationOnce(() => new Promise(() => {}));
		vi.useFakeTimers();
		try {
			const asked = w.ask();
			await vi.advanceTimersByTimeAsync(15_000);
			expect(await asked).toBeInstanceOf(AutoAccountError);
		} finally {
			vi.useRealTimers();
		}
	});

	it('knows one account from another, and starts afresh once it has paid', async () => {
		const w = optional(0n, () => new Error('busy'));
		await w.ask();
		w.claim.mockClear();
		await w.ask('0x00000000000000000000000000000000000000bb');
		expect(w.claim).toHaveBeenCalledTimes(5);
		w.clock.now = 5_000;
		w.claim.mockImplementationOnce(async () => {
			w.balance.value = 100n;
			return '0x1' as const;
		});
		expect(await w.ask()).toBeUndefined();
		w.balance.value = 0n;
		w.claim.mockClear();
		await w.ask();
		expect(w.claim).toHaveBeenCalledTimes(5);
	});

	it('does not hide what is not a refusal', async () => {
		const w = optional(0n, () => new Error('busy'));
		w.getBalance.mockRejectedValueOnce(new Error('no node'));
		await expect(w.ask()).rejects.toThrow('no node');
	});
});
