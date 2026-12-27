import {describe, expect, it} from 'vitest';
import {namesOf} from '#lib/debug/solidity/names.js';

const at = (digit: string) => `0x${digit.repeat(40)}`;

describe('what the debugger calls the contracts of the app', () => {
	it('names a proxied contract by what runs at each address, in any order', () => {
		const records = [
			['Registry', {address: at('A')}],
			['Registry_Proxy', {address: at('A')}],
			['Registry_Router', {address: at('B')}],
			['Registry_Implementation', {address: at('C')}],
			['Token', {address: at('D')}],
		] as const;
		const expected = {
			[at('a')]: 'Registry (proxy)',
			[at('b')]: 'Registry (router)',
			[at('c')]: 'Registry (implementation)',
			[at('d')]: 'Token',
		};
		expect(namesOf(Object.fromEntries(records))).toEqual(expected);
		expect(namesOf(Object.fromEntries([...records].reverse()))).toEqual(
			expected,
		);
	});
});
