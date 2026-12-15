import {describe, expect, it} from 'vitest';
import {createHeads} from '#lib/indexer/heads.js';

describe("the tab's announced heads", () => {
	it('calls the listeners of the announced chain only, until they unsubscribe', () => {
		const heads = createHeads();
		const calls: string[] = [];
		const stopA = heads.of(1)(() => calls.push('a'));
		heads.of(2)(() => calls.push('b'));
		heads.announce(1);
		heads.announce(3);
		expect(calls).toEqual(['a']);
		stopA();
		heads.announce(1);
		expect(calls).toEqual(['a']);
	});

	it('keeps calling the others when one listener throws', () => {
		const heads = createHeads();
		let called = 0;
		heads.of(1)(() => {
			throw new Error('a listener failed');
		});
		heads.of(1)(() => called++);
		heads.announce(1);
		expect(called).toBe(1);
	});

	it('drops no newer listener on a stale unsubscribe', () => {
		const heads = createHeads();
		const stop = heads.of(1)(() => {});
		stop();
		let called = 0;
		heads.of(1)(() => called++);
		stop();
		heads.announce(1);
		expect(called).toBe(1);
	});
});
