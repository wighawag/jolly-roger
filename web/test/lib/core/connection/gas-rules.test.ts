import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
	createGasRules,
	gasRulesOf,
	GLAMSTERDAM_TIMES,
} from '#lib/core/connection/gas-rules.js';

const MAINNET = Date.UTC(2027, 0, 26, 14, 40, 23) / 1000;
const HASH = `0x${'ab'.repeat(32)}`;

const node = (block: unknown) => {
	const getBlock = vi.fn(async () => {
		if (block instanceof Error) throw block;
		return block;
	});
	return {getBlock};
};

describe('a chain whose upgrade has a time', () => {
	it('is asked for a moment, and by default for now', () => {
		let now = (MAINNET - 1) * 1000;
		const rules = createGasRules({id: 1}, () => now);
		expect(rules.repriced()).toBe(false);
		// what is sent after the upgrade is known before it
		expect(rules.repriced(MAINNET)).toBe(true);
		now = MAINNET * 1000;
		expect(rules.repriced()).toBe(true);
		expect(rules.repriced(MAINNET - 1)).toBe(false);
	});

	it('knows the chains that announced theirs', () => {
		expect(GLAMSTERDAM_TIMES[1]).toBe(MAINNET);
		expect(createGasRules({id: 11155111}).repriced()).toBe(true);
	});

	it('takes the time the chain declares, over the one it knows', () => {
		const at = (glamsterdamTime: number | string) =>
			createGasRules({id: 1, properties: {glamsterdamTime}}, () => 5_000);
		expect(at(5).repriced()).toBe(true);
		expect(at('6').repriced()).toBe(false);
		expect(at(0).repriced()).toBe(true);
	});

	it('takes nothing that is not a time', () => {
		for (const glamsterdamTime of ['', 'soon', -1, null, true]) {
			const rules = createGasRules(
				{id: 77, properties: {glamsterdamTime}},
				() => 5_000,
			);
			expect(rules.repriced()).toBe(false);
		}
	});

	it('asks the chain nothing', async () => {
		const client = node({blockAccessListHash: HASH});
		await createGasRules({id: 1}, () => 0).look(client);
		expect(client.getBlock).not.toHaveBeenCalled();
	});
});

describe('a chain nobody has said anything of', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('has the old prices until a block says otherwise', async () => {
		const rules = createGasRules({id: 8453});
		expect(rules.repriced()).toBe(false);
		await rules.look(node({number: 1n}));
		expect(rules.repriced()).toBe(false);
		vi.advanceTimersByTime(60_000);
		await rules.look(node({blockAccessListHash: HASH}));
		expect(rules.repriced()).toBe(true);
	});

	it('is asked at most once a minute, and no more once it has upgraded', async () => {
		const rules = createGasRules({id: 8453});
		const before = node({});
		await Promise.all([rules.look(before), rules.look(before)]);
		await rules.look(before);
		expect(before.getBlock).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(60_000);
		await rules.look(node({blockAccessListHash: HASH}));
		vi.advanceTimersByTime(60_000);
		await rules.look(before);
		expect(before.getBlock).toHaveBeenCalledTimes(1);
		expect(rules.repriced()).toBe(true);
	});

	it('neither fails nor waits long for a node that does not answer', async () => {
		const rules = createGasRules({id: 8453});
		await rules.look(node(new Error('down')));
		expect(rules.repriced()).toBe(false);
		const looked = rules.look({getBlock: () => new Promise(() => {})});
		await vi.advanceTimersByTimeAsync(2_000);
		await looked;
		// and that was no answer: the next look asks again
		const client = node({blockAccessListHash: HASH});
		await rules.look(client);
		expect(rules.repriced()).toBe(true);
	});
});

describe('gasRulesOf', () => {
	it('is one per chain, so whoever looked, looked for all', async () => {
		await gasRulesOf({id: 987}).look(node({blockAccessListHash: HASH}));
		expect(gasRulesOf({id: 987}).repriced()).toBe(true);
		expect(gasRulesOf({id: 986}).repriced()).toBe(false);
		expect(gasRulesOf(undefined).repriced()).toBe(false);
	});
});
