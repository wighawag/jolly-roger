// Where the notifier's services keep their databases (LD13, the local-dev
// spec's Part 4): under localup's STATE_DIR when it is set (one generation, one
// chain), the state that describes a contract one level further under that
// contract's address, so a persistent restart keeps everything, a redeploy to
// a new address starts its indexer and triggers empty, and a fresh start (a new
// generation) starts everything empty without a wipe. NOTIFIER_DATA (the e2e's
// folder) and, without either, `notifier/.data` keep today's single folder.
import {describe, expect, it} from 'vitest';
import path from 'node:path';
import {notifierDataLayout} from '../../notifier/data-layout.mjs';

const ADDRESS = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
const DEFAULT = path.join('web', 'notifier', '.data');

describe('the notifier data layout', () => {
	it('keeps one folder by default, as today', () => {
		const layout = notifierDataLayout({}, DEFAULT);
		expect(layout.perGeneration).toBe(false);
		expect(layout.service('notifier')).toBe(DEFAULT);
		expect(layout.service('missiv')).toBe(DEFAULT);
		expect(layout.contract('notifier', ADDRESS)).toBe(DEFAULT);
	});

	it('keys every service under STATE_DIR, a contract under its address', () => {
		const state = path.join('/tmp', 'checkout', '.localup', 'state', 'g1');
		const layout = notifierDataLayout({STATE_DIR: state}, DEFAULT);
		expect(layout.perGeneration).toBe(true);
		expect(layout.service('notifier')).toBe(path.join(state, 'notifier'));
		expect(layout.service('missiv')).toBe(path.join(state, 'missiv'));
		expect(layout.contract('notifier', ADDRESS)).toBe(
			path.join(state, 'notifier', ADDRESS.toLowerCase()),
		);
	});

	it('gives a redeployed contract its own folder and leaves the chain-level one', () => {
		const layout = notifierDataLayout({STATE_DIR: '/s'}, DEFAULT);
		const other = '0x1111111111111111111111111111111111111111';
		expect(layout.contract('notifier', other)).not.toBe(
			layout.contract('notifier', ADDRESS),
		);
		expect(path.dirname(layout.contract('notifier', other))).toBe(
			layout.service('notifier'),
		);
	});

	it('lets NOTIFIER_DATA win over STATE_DIR (the e2e gives its own folder)', () => {
		const layout = notifierDataLayout(
			{NOTIFIER_DATA: '/e2e/data', STATE_DIR: '/s'},
			DEFAULT,
		);
		expect(layout.perGeneration).toBe(false);
		expect(layout.service('notifier')).toBe('/e2e/data');
		expect(layout.contract('notifier', ADDRESS)).toBe('/e2e/data');
	});

	it('reads an empty value as unset, as ldenv leaves it', () => {
		const layout = notifierDataLayout(
			{NOTIFIER_DATA: '', STATE_DIR: ''},
			DEFAULT,
		);
		expect(layout.perGeneration).toBe(false);
		expect(layout.service('notifier')).toBe(DEFAULT);
	});

	it('refuses an address that is not one, rather than make a path of it', () => {
		const layout = notifierDataLayout({STATE_DIR: '/s'}, DEFAULT);
		expect(() => layout.contract('notifier', '../../etc')).toThrow(
			/not an address/,
		);
		expect(() => layout.contract('notifier', '')).toThrow(/not an address/);
	});
});
