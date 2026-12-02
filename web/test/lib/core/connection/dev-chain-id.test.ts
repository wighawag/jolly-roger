import {describe, it, expect} from 'vitest';
import {
	LOCAL_DEV_CHAIN_ID_RANGE_END,
	LOCAL_DEV_CHAIN_ID_RANGE_START,
	isInLocalDevChainIdRange,
	isLocalDevChainId,
} from '../../../../src/lib/core/connection/dev-chain-id';

describe('the local dev chain ids', () => {
	it("copies rocketh's range: 31337 followed by ten digits", () => {
		expect(LOCAL_DEV_CHAIN_ID_RANGE_START).toBe(313370000000000);
		expect(LOCAL_DEV_CHAIN_ID_RANGE_END).toBe(313379999999999);
	});

	it('knows the range by its edges', () => {
		expect(isInLocalDevChainIdRange(313370000000000)).toBe(true);
		expect(isInLocalDevChainIdRange(313379999999999)).toBe(true);
		expect(isInLocalDevChainIdRange(313369999999999)).toBe(false);
		expect(isInLocalDevChainIdRange(313380000000000)).toBe(false);
		expect(isInLocalDevChainIdRange(31337)).toBe(false);
	});

	it('counts 31337, 1337 and the range as local dev ids, nothing else', () => {
		expect(isLocalDevChainId(31337)).toBe(true);
		expect(isLocalDevChainId(1337)).toBe(true);
		expect(isLocalDevChainId(313370000000001)).toBe(true);
		expect(isLocalDevChainId(1)).toBe(false);
		expect(isLocalDevChainId(11155111)).toBe(false);
	});
});
