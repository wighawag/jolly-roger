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

	describe('whose blocks have the last word', () => {
		const block = (timestamp: number, blockAccessListHash?: string) =>
			node({timestamp: BigInt(timestamp), blockAccessListHash});

		it('is brought up to a block that is ahead of a slow device', async () => {
			// the device says a minute before the upgrade, the chain has had it
			const clock = () => (MAINNET - 60) * 1000;
			const rules = createGasRules({id: 1}, clock);
			expect(rules.repriced()).toBe(false);
			await rules.look(block(MAINNET - 2));
			expect(rules.now()).toBe(MAINNET - 2);
			expect(rules.repriced(rules.now() + 10)).toBe(true);
			await rules.look(block(MAINNET + 10, HASH), 'again');
			expect(rules.repriced()).toBe(true);
		});

		it('is held before the upgrade until a block has it, on a fast device', async () => {
			const clock = () => (MAINNET + 60) * 1000;
			const rules = createGasRules({id: 1}, clock);
			// nothing was seen yet: the clock is all there is
			expect(rules.repriced()).toBe(true);
			await rules.look(block(MAINNET - 5));
			expect(rules.repriced()).toBe(false);
			// it is near all the same, and what is sent for later is told so
			expect(rules.repriced(rules.now() + 10)).toBe(true);
			expect(rules.repriced(MAINNET + 100)).toBe(true);
			await rules.look(block(MAINNET + 1, HASH), 'again');
			expect(rules.repriced()).toBe(true);
		});

		it('goes by the clock again once that look is old, with nobody looking', async () => {
			// a page opened before the upgrade, and left open: its prices change
			let now = (MAINNET - 2_400) * 1000;
			const rules = createGasRules({id: 1}, () => now);
			rules.follow(block(MAINNET - 2_410))();
			await vi.waitFor(() => expect(rules.now()).toBe(MAINNET - 2_400));
			expect(rules.repriced()).toBe(false);
			now = (MAINNET + 1) * 1000;
			expect(rules.repriced()).toBe(true);
		});

		it('is not set back by a node that is behind the others', async () => {
			const clock = () => (MAINNET - 60) * 1000;
			const rules = createGasRules({id: 1}, clock);
			await rules.look(block(MAINNET - 2));
			await rules.look(block(MAINNET - 17), 'again');
			expect(rules.now()).toBe(MAINNET - 2);
		});

		it('is believed by its time where its node leaves the hash out', async () => {
			const rules = createGasRules({id: 11155111});
			await rules.look(block(MAINNET));
			expect(rules.repriced()).toBe(true);
		});

		it('is asked no more once it has upgraded', async () => {
			const rules = createGasRules({id: 11155111});
			await rules.look(block(MAINNET, HASH));
			const client = block(0);
			await rules.look(client, 'again');
			expect(client.getBlock).not.toHaveBeenCalled();
		});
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

	it('is asked again at once by whoever is about to send', async () => {
		const rules = createGasRules({id: 8453});
		await rules.look(node({number: 1n}));
		const client = node({blockAccessListHash: HASH});
		await rules.look(client);
		expect(client.getBlock).not.toHaveBeenCalled();
		await rules.look(client, 'again');
		expect(rules.repriced()).toBe(true);
	});

	it('is followed until it upgrades, or until told to stop', async () => {
		let block: unknown = {number: 1n};
		const client = {getBlock: vi.fn(async () => block)};
		const rules = createGasRules({id: 8453});
		const stop = rules.follow(client);
		await vi.advanceTimersByTimeAsync(600_000);
		expect(rules.repriced()).toBe(false);
		block = {blockAccessListHash: HASH};
		await vi.advanceTimersByTimeAsync(600_000);
		expect(rules.repriced()).toBe(true);
		await vi.advanceTimersByTimeAsync(3_000_000);
		expect(client.getBlock).toHaveBeenCalledTimes(3);
		stop();

		const other = {getBlock: vi.fn(async () => ({number: 1n}))};
		createGasRules({id: 8453}).follow(other)();
		await vi.advanceTimersByTimeAsync(3_000_000);
		expect(other.getBlock).toHaveBeenCalledTimes(1);
	});

	it('is waited for a little longer the first time, when nothing is known', async () => {
		const answersIn = (ms: number, block: unknown) => ({
			getBlock: () =>
				new Promise((resolve) => setTimeout(() => resolve(block), ms)),
		});
		const rules = createGasRules({id: 8453});
		const looked = rules.look(answersIn(3_000, {number: 1n}));
		let waited = false;
		void looked.then(() => (waited = true));
		await vi.advanceTimersByTimeAsync(2_500);
		expect(waited).toBe(false);
		await vi.advanceTimersByTimeAsync(500);
		expect(waited).toBe(true);

		const again = rules.look(answersIn(3_000, {number: 2n}), 'again');
		waited = false;
		void again.then(() => (waited = true));
		await vi.advanceTimersByTimeAsync(2_000);
		expect(waited).toBe(true);
	});

	it('is asked again after a client that could not ask', async () => {
		const rules = createGasRules({id: 8453});
		await rules.look({} as never);
		await rules.look(node({blockAccessListHash: HASH}), 'again');
		expect(rules.repriced()).toBe(true);
	});

	it('neither fails nor waits long for a node that does not answer', async () => {
		const rules = createGasRules({id: 8453});
		await rules.look(node(new Error('down')));
		expect(rules.repriced()).toBe(false);
		let answer!: (block: unknown) => void;
		const looked = rules.look({
			getBlock: () => new Promise((resolve) => (answer = resolve)),
		});
		await vi.advanceTimersByTimeAsync(5_000);
		await looked;
		expect(rules.repriced()).toBe(false);
		// late, and heard all the same
		answer({blockAccessListHash: HASH});
		await vi.advanceTimersByTimeAsync(0);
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
