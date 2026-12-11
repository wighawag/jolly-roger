import {describe, expect, it} from 'vitest';
import {indexerEnabled} from '#lib/indexer/switch.js';

/**
 * THE INDEXER'S ONE SWITCH, `PUBLIC_INDEXER_ENABLED`: on only when it says
 * `true`, so an unset, empty or `false` value (a project that runs on eth_call
 * alone, a sepolia build) composes no indexer at all.
 */
describe('the indexer switch', () => {
	it('is on when the variable is true', () => {
		expect(indexerEnabled('true')).toBe(true);
	});

	it('is off when the variable is unset, empty, false or anything else', () => {
		for (const value of [undefined, '', 'false', '0', 'yes', 'TRUE ']) {
			expect(indexerEnabled(value)).toBe(false);
		}
	});
});
