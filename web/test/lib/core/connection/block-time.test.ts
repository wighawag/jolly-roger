import {describe, it, expect} from 'vitest';
import {
	blockTimeMsOf,
	pollingIntervalOf,
} from '#lib/core/connection/block-time.js';

const chain = (averageBlockTimeMs?: unknown) => ({
	properties: {averageBlockTimeMs},
});

describe('how long a chain takes to make a block', () => {
	it('is what it declares, or twelve seconds', () => {
		expect(blockTimeMsOf(chain(1_000))).toBe(1_000);
		for (const none of [undefined, {}, chain(), chain(0), chain('1000')])
			expect(blockTimeMsOf(none)).toBe(12_000);
	});

	it('is what a client asks for a receipt by, within bounds', () => {
		expect(pollingIntervalOf(chain(2_000))).toBe(1_000);
		expect(pollingIntervalOf(chain(1_000))).toBe(500);
		expect(pollingIntervalOf(chain(100))).toBe(500);
		// viem's own, where the chain declares nothing
		expect(pollingIntervalOf(undefined)).toBe(4_000);
	});
});
