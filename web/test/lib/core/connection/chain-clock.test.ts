import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
	chainClockOf,
	createChainClock,
	keepChainClock,
} from '#lib/core/connection/chain-clock.js';

/** The device's time, which is the real one unless a test says how wrong it is. */
const NOW = 1_900_000_000;
const deviceIs = (seconds: number) => vi.setSystemTime(seconds * 1000);

const onDemand = {
	properties: {blocksOnDemand: true, averageBlockTimeMs: 1000},
};

describe('the clock of a chain that makes blocks on demand', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		deviceIs(NOW);
	});
	afterEach(() => vi.useRealTimers());

	it('is not made for any other chain', () => {
		expect(createChainClock(undefined)).toBeUndefined();
		expect(createChainClock({})).toBeUndefined();
		expect(createChainClock({properties: {}})).toBeUndefined();
		expect(
			createChainClock({properties: {blocksOnDemand: false}}),
		).toBeUndefined();
		const client = {};
		keepChainClock(client, undefined);
		expect(chainClockOf(client)).toBeUndefined();
	});

	it('is the clock of whoever holds the client', () => {
		const clock = createChainClock(onDemand);
		const client = {};
		keepChainClock(client, clock);
		expect(chainClockOf(client)).toBe(clock);
		expect(chainClockOf({})).toBeUndefined();
	});

	it("says the block time the chain declares, or Ethereum's", () => {
		expect(createChainClock(onDemand)!.blockTimeMs).toBe(1000);
		expect(
			createChainClock({properties: {blocksOnDemand: true}})!.blockTimeMs,
		).toBe(12_000);
	});

	it('is the device’s, however old the last block is', () => {
		const clock = createChainClock(onDemand)!;
		expect(clock.now()).toBe(NOW);
		expect(clock.hasSeenABlock()).toBe(false);
		clock.saw({number: 5, timestamp: NOW - 290}, NOW * 1000, NOW * 1000);
		expect(clock.hasSeenABlock()).toBe(true);
		expect(clock.now()).toBe(NOW);
	});

	it('leaves a right device alone when a block arrives', () => {
		const clock = createChainClock(onDemand)!;
		clock.saw({number: 5, timestamp: NOW - 290}, NOW * 1000, NOW * 1000);
		deviceIs(NOW + 100.9);
		// made at NOW + 100.4, a moment after the look at NOW + 100
		clock.saw(
			{number: 5, timestamp: NOW - 290},
			(NOW + 100) * 1000,
			(NOW + 100) * 1000,
		);
		clock.saw({number: 6, timestamp: NOW + 100}, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW + 100.9);
		expect(clock.timesSetBack()).toBe(0);
	});

	it('brings a slow device up to the last block', () => {
		deviceIs(NOW - 600);
		const clock = createChainClock(onDemand)!;
		clock.saw({number: 5, timestamp: NOW - 50}, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW - 50);
		expect(clock.timesSetBack()).toBe(0);
	});

	it('brings a fast device back once a block arrives, and says so', () => {
		deviceIs(NOW + 600);
		const clock = createChainClock(onDemand)!;
		clock.saw({number: 5, timestamp: NOW - 50}, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW + 600);
		deviceIs(NOW + 601);
		clock.saw({number: 6, timestamp: NOW}, Date.now(), Date.now());
		// at most the block's time at the look before, and a second for its fraction
		expect(clock.now()).toBe(NOW + 2);
		expect(clock.timesSetBack()).toBe(1);
		// a block seen long after the look before it says less, and undoes nothing
		deviceIs(NOW + 801);
		clock.saw({number: 7, timestamp: NOW + 201}, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW + 202);
		expect(clock.timesSetBack()).toBe(1);
	});

	it('does not take an older block from a node behind for one that arrives', () => {
		const clock = createChainClock(onDemand)!;
		clock.saw({number: 6, timestamp: NOW - 10}, NOW * 1000, NOW * 1000);
		clock.saw({number: 5, timestamp: NOW - 300}, NOW * 1000, NOW * 1000);
		expect(clock.now()).toBe(NOW);
		expect(clock.timesSetBack()).toBe(0);
	});

	it('follows the newest look when the device’s clock was changed meanwhile', () => {
		const clock = createChainClock(onDemand)!;
		deviceIs(NOW - 600);
		clock.saw({number: 5, timestamp: NOW}, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW);
		// put right by its owner
		deviceIs(NOW + 10);
		clock.saw({number: 5, timestamp: NOW}, Date.now(), Date.now());
		deviceIs(NOW + 11);
		clock.saw({number: 6, timestamp: NOW + 10}, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW + 11);
	});

	it('is the node’s when it says it, however wrong the device', () => {
		for (const wrong of [-86_400, 600, 86_400]) {
			deviceIs(NOW + wrong);
			const clock = createChainClock(onDemand)!;
			clock.told(NOW, Date.now() - 100, Date.now());
			expect(clock.now()).toBe(NOW);
			expect(clock.timesSetBack()).toBe(wrong > 0 ? 1 : 0);
		}
	});

	it('does not go back and forth with the fraction of a second the node leaves out', () => {
		const clock = createChainClock(onDemand)!;
		const offsets: number[] = [];
		let last = 0;
		for (const at of [0.2, 60.8, 120.2, 180.8, 240.2]) {
			deviceIs(NOW + at + 0.5);
			clock.told(NOW + Math.floor(at), Date.now(), Date.now());
			expect(clock.now()).toBeGreaterThan(last);
			expect(Math.abs(clock.now() - (NOW + at))).toBeLessThanOrEqual(1);
			offsets.push(clock.now() - Date.now() / 1000);
			last = clock.now();
		}
		// settled once two answers have been put together
		for (const offset of offsets.slice(2)) {
			expect(offset).toBeCloseTo(offsets[1], 5);
		}
		expect(clock.timesSetBack()).toBeLessThanOrEqual(1);
	});

	it('goes by what the node last said, when the device’s clock is changed', () => {
		const clock = createChainClock(onDemand)!;
		clock.told(NOW, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW);
		deviceIs(NOW + 3600);
		clock.told(NOW + 5, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW + 5);
	});

	it('is not set back by a block a wallet serves late, once the node said the time', () => {
		const clock = createChainClock(onDemand)!;
		clock.told(NOW, Date.now(), Date.now());
		clock.saw({number: 5, timestamp: NOW - 290}, Date.now(), Date.now());
		deviceIs(NOW + 20);
		clock.saw({number: 5, timestamp: NOW - 290}, Date.now(), Date.now());
		clock.saw({number: 6, timestamp: NOW + 1}, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW + 20);
		// but no block is of the future
		clock.saw({number: 7, timestamp: NOW + 30}, Date.now(), Date.now());
		expect(clock.now()).toBe(NOW + 30);
	});
});
