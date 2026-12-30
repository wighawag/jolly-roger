import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {writable} from 'svelte/store';
import type {OnchainOperation} from '../../../src/lib/account/AccountData';
import {
	NOT_FOUND_YET_MS,
	asShown,
	notFoundYetFor,
	operationAsShown,
	operationsAsShown,
} from '../../../src/lib/account/not-found-yet';

const SENT = 1_800_000_000_000;

const operation = (inclusion: string | undefined, ...sentAt: number[]) =>
	({
		attempts: sentAt.map((broadcastTimestampMs) => ({broadcastTimestampMs})),
		state: inclusion && {inclusion},
	}) as unknown as OnchainOperation;

describe('not found yet', () => {
	it('is for a while after the transaction was sent, then no more', () => {
		const op = operation('NotFound', SENT);
		expect(notFoundYetFor(op, SENT)).toBe(NOT_FOUND_YET_MS);
		expect(notFoundYetFor(op, SENT + 9_000)).toBe(NOT_FOUND_YET_MS - 9_000);
		expect(notFoundYetFor(op, SENT + NOT_FOUND_YET_MS)).toBe(0);
	});

	it('is only for what was not found', () => {
		for (const inclusion of [undefined, 'InMemPool', 'Dropped', 'Included']) {
			const op = operation(inclusion, SENT);
			expect(notFoundYetFor(op, SENT)).toBe(0);
			expect(asShown(op, SENT)).toBe(op);
		}
	});

	it('starts again when the transaction is sent again', () => {
		const op = operation('NotFound', SENT, SENT + NOT_FOUND_YET_MS);
		expect(notFoundYetFor(op, SENT + NOT_FOUND_YET_MS)).toBe(NOT_FOUND_YET_MS);
	});

	it('does not last until a far away time when the clock was set back', () => {
		const op = operation('NotFound', SENT);
		expect(notFoundYetFor(op, SENT - 2_000)).toBe(NOT_FOUND_YET_MS + 2_000);
		expect(notFoundYetFor(op, SENT - 86_400_000)).toBe(0);
	});

	it('is not for one with no time of sending', () => {
		expect(notFoundYetFor(operation('NotFound'), SENT)).toBe(0);
		expect(notFoundYetFor(operation('NotFound', NaN), SENT)).toBe(0);
	});
});

describe('the operations as they are shown', () => {
	beforeEach(() => void vi.useFakeTimers({now: SENT}));
	afterEach(() => void vi.useRealTimers());

	it('turn to not found by themselves, each in its time', () => {
		const stored = writable({
			a: operation('NotFound', SENT - 60_000),
			b: operation('NotFound', SENT),
			c: operation('Dropped', SENT),
		});
		let shown: Record<string, OnchainOperation> = {};
		const stop = operationsAsShown(stored).subscribe((ops) => (shown = ops));
		const states = () => Object.values(shown).map((o) => o.state?.inclusion);
		expect(states()).toEqual([undefined, undefined, 'Dropped']);
		vi.advanceTimersByTime(NOT_FOUND_YET_MS - 60_000);
		expect(states()).toEqual(['NotFound', undefined, 'Dropped']);
		vi.advanceTimersByTime(60_000);
		expect(states()).toEqual(['NotFound', 'NotFound', 'Dropped']);
		expect(vi.getTimerCount()).toBe(0);
		stop();
	});

	it('leave no timer behind, and follow one operation as well', () => {
		const stored = writable<OnchainOperation | undefined>(undefined);
		const seen: unknown[] = [];
		const stop = operationAsShown(stored).subscribe((op) =>
			seen.push(op && (op.state?.inclusion ?? 'none')),
		);
		stored.set(operation('NotFound', SENT));
		stored.set(operation('Included', SENT));
		stored.set(operation('NotFound', SENT));
		expect(seen).toEqual([undefined, 'none', 'Included', 'none']);
		stop();
		expect(vi.getTimerCount()).toBe(0);
	});
});
