import {describe, it, expect} from 'vitest';
import {nonceCacheApplies} from '../../../../src/lib/core/connection/nonce-cache-store';

/**
 * WHEN THE STALE-NONCE DETECTOR RUNS: on a local dev chain id, with the app's
 * own node RPC to compare the wallet against, in a browser. Not on a dev BUILD:
 * a production build pointed at a local chain (the e2e's, the real-wallet
 * suite's, a LAN box's) meets node resets too, which is where a stale nonce
 * comes from. The same reasoning as the chain-reset notice (`chain-reset.ts`).
 */
describe('nonceCacheApplies', () => {
	const base = {
		browser: true,
		appRpcUrl: 'http://127.0.0.1:8545',
	};

	it('runs on 31337, 1337 and the fresh-id range', () => {
		expect(nonceCacheApplies({...base, chainId: 31337})).toBe(true);
		expect(nonceCacheApplies({...base, chainId: 1337})).toBe(true);
		expect(nonceCacheApplies({...base, chainId: 313370000000001})).toBe(true);
	});

	it('does not run on any other chain, whatever the build', () => {
		expect(nonceCacheApplies({...base, chainId: 1})).toBe(false);
		expect(nonceCacheApplies({...base, chainId: 11155111})).toBe(false);
		expect(nonceCacheApplies({...base, chainId: 313380000000000})).toBe(false);
	});

	it('needs the app RPC to compare against', () => {
		expect(
			nonceCacheApplies({...base, appRpcUrl: undefined, chainId: 31337}),
		).toBe(false);
		expect(nonceCacheApplies({...base, appRpcUrl: '', chainId: 31337})).toBe(
			false,
		);
	});

	it('does not run outside a browser (server rendering)', () => {
		expect(nonceCacheApplies({...base, browser: false, chainId: 31337})).toBe(
			false,
		);
	});
});
