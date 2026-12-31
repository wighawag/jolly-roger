import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {get, readable} from 'svelte/store';
import {BaseError, type PublicClient} from 'viem';
import {createBalanceCheckStore} from '#lib/core/transaction/balance-check-store.js';
import {askOnceFunded, justFundedOn} from '#lib/core/transaction/index.js';
import {
	JUST_FUNDED_PAUSE_MS,
	NoLongerWantedError,
} from '#lib/core/transaction/just-funded.js';

/**
 * AN ACCOUNT FUNDED A MOMENT AGO, on a public RPC some of whose nodes do not
 * have the block that funded it yet: each refusal for want of funds is asked
 * again, and nobody is told they are short of what they were just given.
 */
const ADDR = '0xaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaA' as const;
const noFunds = () =>
	new Error('insufficient funds for gas * price + value: balance 0');
/** What geth answers an estimate of an account it sees with nothing. */
const noGas = () => new BaseError('gas required exceeds allowance (0)');

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('how long funds may be unseen', () => {
	it("follows the chain's block time, and is ten seconds at least", () => {
		const of = (averageBlockTimeMs?: number) =>
			justFundedOn({properties: {averageBlockTimeMs}}).within;
		expect(justFundedOn(undefined).within).toBe(36_000);
		expect(of(undefined)).toBe(36_000);
		expect(of(12_000)).toBe(36_000);
		expect(of(5_000)).toBe(15_000);
		expect(of(1_000)).toBe(10_000);
	});
});

describe('asking once funded', () => {
	it('asks again until the node has seen the funds', async () => {
		const ask = vi
			.fn(async () => 'sent')
			.mockRejectedValueOnce(noGas())
			.mockRejectedValueOnce(noFunds());
		const asked = askOnceFunded(justFundedOn({}), ask);
		await vi.advanceTimersByTimeAsync(2 * JUST_FUNDED_PAUSE_MS);
		expect(await asked).toBe('sent');
		expect(ask).toHaveBeenCalledTimes(3);
	});

	it('gives up in the end, with what the node said', async () => {
		const ask = vi.fn(async () => {
			throw noFunds();
		});
		const asked = expect(askOnceFunded(justFundedOn({}), ask)).rejects.toThrow(
			/insufficient funds/,
		);
		await vi.runAllTimersAsync();
		await asked;
		expect(ask).toHaveBeenCalledTimes(1 + 36_000 / JUST_FUNDED_PAUSE_MS);
	});

	it('asks once for any other refusal, and for an account nobody funded', async () => {
		const reverted = vi.fn(async () => {
			throw new Error('execution reverted: SeatTaken');
		});
		await expect(askOnceFunded(justFundedOn({}), reverted)).rejects.toThrow(
			/SeatTaken/,
		);
		expect(reverted).toHaveBeenCalledOnce();
		const short = vi.fn(async () => {
			throw noFunds();
		});
		await expect(askOnceFunded(undefined, short)).rejects.toThrow(
			/insufficient/,
		);
		expect(short).toHaveBeenCalledOnce();
	});
});

describe('what is not wanted any more', () => {
	it('is not asked again', async () => {
		let wanted = true;
		const ask = vi.fn(async () => {
			throw noFunds();
		});
		const asked = expect(
			askOnceFunded(justFundedOn({}), ask, () => wanted),
		).rejects.toBeInstanceOf(NoLongerWantedError);
		await vi.advanceTimersByTimeAsync(0);
		wanted = false;
		await vi.runAllTimersAsync();
		await asked;
		expect(ask).toHaveBeenCalledOnce();
	});
});

describe('the balance check of an account just funded', () => {
	/** A node that has not seen the funds for its first `behind` answers. */
	function check(justFunded: boolean, behind: number) {
		let asked = 0;
		const update = vi.fn(async () => ({
			step: 'Loaded',
			value: asked++ < behind ? 0n : 10n ** 18n,
		}));
		const fast = {maxFeePerGas: 2n, maxPriorityFeePerGas: 1n};
		const store = createBalanceCheckStore({
			publicClient: {
				estimateContractGas: vi
					.fn(async () => 21_000n)
					.mockRejectedValueOnce(noGas()),
			} as unknown as PublicClient,
			gasFee: {
				subscribe: readable({step: 'Loaded', fast}).subscribe,
				status: readable({loading: false, lastSuccessfulFetch: Date.now()}),
				update: async () => ({step: 'Loaded', fast}),
			} as never,
		});
		const steps: string[] = [];
		store.subscribe(({step}) => steps.push(step));
		const checked = store.ensureCanAfford(
			{
				contract: {
					address: ADDR,
					abi: [],
					functionName: 'createGame',
					args: [],
					account: ADDR,
				},
			},
			{
				balance: {...readable({step: 'Loaded', value: 0n}), update} as never,
				sender: ADDR,
				justFunded: justFunded ? justFundedOn({}) : undefined,
			},
		);
		return {store, checked, steps};
	}

	it('waits for the node to see the funds, and says nothing of being short', async () => {
		const {checked, steps} = check(true, 2);
		await vi.runAllTimersAsync();
		expect((await checked).gas).toBe(21_000n);
		expect(steps).not.toContain('insufficient');
	});

	it('shows it is short in the end, and at once for any other account', async () => {
		const {store} = check(true, Infinity);
		await vi.advanceTimersByTimeAsync(JUST_FUNDED_PAUSE_MS);
		expect(get(store).step).toBe('estimating');
		await vi.runAllTimersAsync();
		expect(get(store).step).toBe('insufficient');

		const other = check(false, Infinity);
		await vi.advanceTimersByTimeAsync(0);
		expect(get(other.store).step).toBe('insufficient');
	});
});
