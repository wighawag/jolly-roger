import {describe, it, expect} from 'vitest';
import {chainRpcUrlForWallet} from '../../../../src/lib/core/connection/chain-rpc-url';

const FRESH = 313370000000001;

describe('chainRpcUrlForWallet: one RPC URL per fresh chain id', () => {
	it('adds ?chainId=<id> for an id in the local dev range', () => {
		// `//:8545` as resolveURLForThisPage leaves it for a page on 127.0.0.1.
		expect(chainRpcUrlForWallet('http://127.0.0.1:8545', FRESH)).toBe(
			'http://127.0.0.1:8545/?chainId=313370000000001',
		);
	});

	it('keeps a path such as /rpc', () => {
		expect(chainRpcUrlForWallet('http://192.168.1.7:8545/rpc', FRESH)).toBe(
			'http://192.168.1.7:8545/rpc?chainId=313370000000001',
		);
	});

	it('keeps an existing query, and replaces a stale chainId', () => {
		expect(chainRpcUrlForWallet('http://127.0.0.1:8545/?a=1', FRESH)).toBe(
			'http://127.0.0.1:8545/?a=1&chainId=313370000000001',
		);
		expect(
			chainRpcUrlForWallet(
				'http://127.0.0.1:8545/?chainId=313370000000000',
				FRESH,
			),
		).toBe('http://127.0.0.1:8545/?chainId=313370000000001');
	});

	it('leaves 31337 and 1337 exactly as they are, so existing networks still match', () => {
		expect(chainRpcUrlForWallet('http://127.0.0.1:8545', 31337)).toBe(
			'http://127.0.0.1:8545',
		);
		expect(chainRpcUrlForWallet('http://127.0.0.1:8545', 1337)).toBe(
			'http://127.0.0.1:8545',
		);
	});

	it('leaves a real network alone', () => {
		expect(chainRpcUrlForWallet('https://rpc.example/x', 1)).toBe(
			'https://rpc.example/x',
		);
	});

	it('no URL stays no URL, and a URL it cannot parse is left as given', () => {
		expect(chainRpcUrlForWallet(undefined, FRESH)).toBeUndefined();
		expect(chainRpcUrlForWallet('not a url', FRESH)).toBe('not a url');
	});
});
