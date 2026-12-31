import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import type {PublicClient} from 'viem';
import {AutoAccountError, fundAccount} from '#lib/core/auto-account/fund.js';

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
