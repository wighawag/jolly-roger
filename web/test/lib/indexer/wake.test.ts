import {describe, expect, it, vi, afterEach} from 'vitest';
import {createWakePolicy, DEFAULT_WAKE_BACKSTOP} from '#lib/indexer/wake.js';

afterEach(() => {
	vi.useRealTimers();
});

describe('when an indexed store wakes its host', () => {
	it("'each-head' wakes on every head, and on a demand", () => {
		let wakes = 0;
		const policy = createWakePolicy('each-head', () => wakes++);
		policy.head();
		policy.head();
		policy.demand();
		expect(wakes).toBe(3);
	});

	it('false ignores heads but not a demand', () => {
		let wakes = 0;
		const policy = createWakePolicy(false, () => wakes++);
		policy.head();
		expect(wakes).toBe(0);
		policy.demand();
		expect(wakes).toBe(1);
	});

	it("'on-demand' wakes at once on a demand, and cancels the backstop it makes moot", () => {
		vi.useFakeTimers();
		let wakes = 0;
		const policy = createWakePolicy('on-demand', () => wakes++);
		policy.head();
		policy.head();
		expect(wakes).toBe(0);
		policy.demand();
		expect(wakes).toBe(1);
		vi.advanceTimersByTime(DEFAULT_WAKE_BACKSTOP.maxWaitMs * 2);
		expect(wakes).toBe(1);
	});

	it("'on-demand' backstop: once the chain is quiet, a burst of heads wakes it once", () => {
		vi.useFakeTimers();
		let wakes = 0;
		const policy = createWakePolicy('on-demand', () => wakes++, {
			backstop: {idleMs: 100, maxWaitMs: 1000},
		});
		for (let i = 0; i < 5; i++) {
			policy.head();
			vi.advanceTimersByTime(50);
		}
		expect(wakes).toBe(0);
		vi.advanceTimersByTime(100);
		expect(wakes).toBe(1);
		vi.advanceTimersByTime(2000);
		expect(wakes).toBe(1);
	});

	it("'on-demand' backstop: heads that never stop still wake it by maxWaitMs, under etherfold's 4 s rest", () => {
		vi.useFakeTimers();
		let wakes = 0;
		const policy = createWakePolicy('on-demand', () => wakes++, {
			backstop: {idleMs: 100, maxWaitMs: 400},
		});
		for (let t = 0; t < 400; t += 50) {
			policy.head();
			vi.advanceTimersByTime(50);
		}
		expect(wakes).toBe(1);
		expect(DEFAULT_WAKE_BACKSTOP.maxWaitMs).toBeLessThan(4000);
	});

	it('wakes nothing once stopped', () => {
		vi.useFakeTimers();
		let wakes = 0;
		const policy = createWakePolicy('on-demand', () => wakes++);
		policy.head();
		policy.stop();
		vi.advanceTimersByTime(DEFAULT_WAKE_BACKSTOP.maxWaitMs * 2);
		policy.demand();
		policy.head();
		expect(wakes).toBe(0);
	});
});
