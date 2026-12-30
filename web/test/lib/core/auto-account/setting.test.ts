import {describe, it, expect} from 'vitest';
import {resolveAutoAccount} from '#lib/core/auto-account/setting.js';

const good = {
	setting: '7529638',
	chainId: 7529638,
	hasNode: true,
	hasFaucet: true,
};

describe('PUBLIC_AUTO_ACCOUNT', () => {
	it('is off when it is empty, whatever else is set', () => {
		for (const setting of [undefined, '', '  '])
			expect(resolveAutoAccount({...good, setting})).toEqual({use: false});
	});

	it('is on when it names the chain the app is built for', () => {
		expect(resolveAutoAccount(good)).toEqual({use: true});
		expect(resolveAutoAccount({...good, setting: ' 7529638 '})).toEqual({
			use: true,
		});
	});

	it('stops a build for another chain, and never takes a plain yes', () => {
		for (const setting of ['31337', 'true', '1', '0x72e4a6', '7529638.0'])
			expect(resolveAutoAccount({...good, setting})).toMatchObject({
				use: false,
				error: expect.stringContaining('built for chain 7529638'),
			});
		expect(resolveAutoAccount({...good, chainId: 1}).use).toBe(false);
	});

	it('takes `dev` for any local dev chain, and for no other', () => {
		for (const chainId of [31337, 1337, 313370000000001])
			expect(resolveAutoAccount({...good, setting: 'dev', chainId})).toEqual({
				use: true,
			});
		for (const chainId of [1, 10, 8453, 11155111, 7529638, 313380000000000])
			expect(
				resolveAutoAccount({...good, setting: 'dev', chainId}),
			).toMatchObject({
				use: false,
				error: expect.stringContaining('not a local dev chain'),
			});
		expect(
			resolveAutoAccount({...good, setting: 'dev', hasFaucet: false}).use,
		).toBe(false);
	});

	it('says what is missing', () => {
		expect(resolveAutoAccount({...good, hasNode: false})).toMatchObject({
			error: expect.stringContaining('PUBLIC_NODE_URL'),
		});
		expect(resolveAutoAccount({...good, hasFaucet: false})).toMatchObject({
			error: expect.stringContaining('PUBLIC_FAUCET_API'),
		});
	});
});
