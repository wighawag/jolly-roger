import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {createAccountData} from '../../../src/lib/account/AccountData';
import {createToastConnector} from '../../../src/lib/account/toastConnector';
import {NOT_FOUND_YET_MS} from '../../../src/lib/account/not-found-yet';
import type {OverlayRegistry} from '../../../src/lib/core/ui/overlay';
import {
	ALICE,
	SCOPE,
	accountStore,
	clock,
	controlledStorage,
	deployments,
	trackedTransaction,
} from './account-data-harness';

/**
 * WHICH OPERATIONS RAISE AN ERROR TOAST: every one that fails, except one whose
 * sender declared that its failure means only that somebody else did it
 * (`failureIsBenign` in its metadata). The rule reads that declaration and
 * nothing else: two operations calling the same function are told apart by it.
 */
const {toast} = vi.hoisted(() => ({
	toast: {
		loading: vi.fn(),
		success: vi.fn(),
		error: vi.fn(),
		warning: vi.fn(),
		dismiss: vi.fn(),
	},
}));
vi.mock('svelte-sonner', () => ({toast}));

const overlays = {
	use: () => ({open: vi.fn()}),
} as unknown as OverlayRegistry;

type State = {inclusion: string; outcome?: string; final?: boolean};
const PENDING: State = {inclusion: 'InMemPool'};
const REVERTED: State = {
	inclusion: 'Included',
	outcome: 'Failure',
	final: false,
};
const CONFIRMED: State = {
	inclusion: 'Included',
	outcome: 'Success',
	final: false,
};

let stop: (() => void) | undefined;
beforeEach(() => {
	for (const fn of Object.values(toast)) fn.mockClear();
});
afterEach(() => {
	stop?.();
	stop = undefined;
	vi.useRealTimers();
});

/** The connector over the real store, connected, with one operation sent. */
async function sent(
	declared: Record<string, unknown>,
	options?: {before?: State; operations?: 'all' | 'failures'},
) {
	const accountData = createAccountData({
		accountStore: accountStore(ALICE),
		deployments,
		clock,
		scopeAddress: SCOPE,
		storageAdapter: () => controlledStorage().adapter(),
	});
	const release = accountData.subscribe(() => {});
	await vi.waitFor(() => expect(accountData.isReady()).toBe(true));

	const add = () => {
		const tx = trackedTransaction(ALICE, 1) as {metadata: object};
		accountData.addOperationFromTrackedTransaction({
			...tx,
			metadata: {...tx.metadata, ...declared},
		} as never);
		const [key] = Object.keys(accountData.read()!.operations);
		return key;
	};
	const patch = (key: string, state: State) =>
		accountData
			.writer()!
			.patchItem('operations', key, (op) => ({...op, state: state as never}));

	const connector = createToastConnector({
		accountData,
		overlays,
		operations: options?.operations,
	});
	let key: string;
	if (options?.before) {
		key = add();
		patch(key, options.before);
		connector.connect();
	} else {
		connector.connect();
		key = add();
	}
	stop = () => {
		connector.disconnect();
		release();
	};
	return {
		observed: (state: State) => patch(key, state),
		remove: () => accountData.writer()!.removeItem('operations', key),
	};
}

const shown = () => toast.loading.mock.calls.at(-1)?.[1].id;

describe('the error toast', () => {
	it('shows a failure, until it is closed', async () => {
		const operation = await sent({});
		operation.observed(REVERTED);
		expect(toast.error).toHaveBeenCalledOnce();
		expect(toast.error.mock.calls[0][0]).toBe('setMessage');
		expect(toast.error.mock.calls[0][1]).toMatchObject({
			description: 'Transaction failed',
			duration: Infinity,
		});
	});

	it('is not raised for an operation whose failure was declared benign', async () => {
		const operation = await sent({failureIsBenign: true});
		operation.observed(PENDING);
		const pending = shown();
		expect(pending).toBeDefined();

		operation.observed(REVERTED);
		expect(toast.error).not.toHaveBeenCalled();
		// and what it was showing goes: nothing is pending any more
		expect(toast.dismiss).toHaveBeenCalledWith(pending);
	});

	it('is not raised for one however it failed', async () => {
		const operation = await sent({failureIsBenign: true});
		operation.observed({inclusion: 'NotFound'});
		operation.observed({inclusion: 'Dropped', final: false});
		operation.observed({inclusion: 'Dropped', final: true});
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('leaves the rest of a benign operation as any other', async () => {
		const operation = await sent({failureIsBenign: true});
		operation.observed({inclusion: 'NotFound'});
		toast.loading.mockClear();
		// found again: a node that had not seen it yet
		operation.observed(PENDING);
		expect(toast.loading).toHaveBeenCalledOnce();
		operation.observed(CONFIRMED);
		expect(toast.success).toHaveBeenCalledOnce();
	});

	it('says nothing after a reload of a benign one that had failed', async () => {
		await sent({failureIsBenign: true}, {before: REVERTED});
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('still shows any other that had failed, after a reload', async () => {
		await sent({}, {before: REVERTED});
		expect(toast.error).toHaveBeenCalledOnce();
	});
});

describe('where only failures raise a toast', () => {
	const failures = {operations: 'failures'} as const;

	/** Nothing drawn: a toast lays the page out when it is made, hidden or not. */
	const nothingMade = () => {
		for (const make of ['loading', 'success', 'error', 'warning'] as const) {
			expect(toast[make], make).not.toHaveBeenCalled();
		}
	};

	it('makes none for an operation that is sent, included and gone', async () => {
		const operation = await sent({}, failures);
		operation.observed(PENDING);
		operation.observed(CONFIRMED);
		operation.observed({...CONFIRMED, final: true});
		operation.remove();
		nothingMade();
		// `dismiss()` with no id closes every toast in the app
		expect(toast.dismiss).not.toHaveBeenCalled();
	});

	it('closes nothing of anybody else when the account goes with one pending', async () => {
		const operation = await sent({}, failures);
		operation.observed(PENDING);
		stop?.();
		stop = undefined;
		expect(toast.dismiss).not.toHaveBeenCalled();
	});

	it('shows one that fails after being pending, with what to do about it', async () => {
		const operation = await sent({}, failures);
		operation.observed(PENDING);
		operation.observed(REVERTED);
		expect(toast.error).toHaveBeenCalledOnce();
		expect(toast.error.mock.calls[0][1]).toMatchObject({
			description: 'Transaction failed',
			duration: Infinity,
			action: {label: 'Inspect'},
		});
	});

	it('closes the failure of one that was only not found yet', async () => {
		const operation = await sent({}, failures);
		operation.observed({inclusion: 'NotFound'});
		const {id} = toast.error.mock.calls[0][1];
		operation.observed(PENDING);
		expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith(id);
		operation.observed(CONFIRMED);
		expect(toast.loading).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
	});

	it('raises none for a failure declared benign', async () => {
		const operation = await sent({failureIsBenign: true}, failures);
		operation.observed(PENDING);
		operation.observed(REVERTED);
		nothingMade();
	});

	it('follows the same rule on what a page finds when it loads', async () => {
		await sent({}, {...failures, before: PENDING});
		nothingMade();
		stop?.();
		await sent({}, {...failures, before: REVERTED});
		expect(toast.error).toHaveBeenCalledOnce();
	});

	it('is asked for: every operation raises one otherwise', async () => {
		const operation = await sent({}, {operations: 'all'});
		operation.observed(CONFIRMED);
		expect(toast.loading).toHaveBeenCalledOnce();
		expect(toast.success).toHaveBeenCalledOnce();
	});
});

/**
 * A TRANSACTION THE NODE HAS NOT HEARD OF YET is pending, not missing. The
 * harness sends at 1000, so with the clock there the transaction is young, and
 * in every other suite of this file it is as old as it can be.
 */
describe('a transaction not found', () => {
	const NOT_FOUND: State = {inclusion: 'NotFound'};
	const justSent = (at = 1000) => vi.useFakeTimers({now: at});
	const missing = {description: 'Transaction not found', duration: Infinity};

	for (const operations of ['all', 'failures'] as const) {
		it(`raises no error when it was just sent, and is included (${operations})`, async () => {
			justSent();
			const operation = await sent({}, {operations});
			operation.observed(NOT_FOUND);
			vi.advanceTimersByTime(9_000);
			operation.observed(CONFIRMED);
			vi.advanceTimersByTime(2 * NOT_FOUND_YET_MS);
			expect(toast.error).not.toHaveBeenCalled();
			const all = operations === 'all' ? 1 : 0;
			expect(toast.loading).toHaveBeenCalledTimes(all);
			expect(toast.success).toHaveBeenCalledTimes(all);
		});
	}

	it('is an error once it is missing for too long, although nothing more is observed', async () => {
		justSent();
		const operation = await sent({});
		operation.observed(NOT_FOUND);
		const pending = shown();
		vi.advanceTimersByTime(NOT_FOUND_YET_MS - 5_000);
		expect(toast.error).not.toHaveBeenCalled();
		vi.advanceTimersByTime(5_000);
		expect(toast.error).toHaveBeenCalledOnce();
		expect(toast.error.mock.calls[0][1]).toMatchObject(missing);
		expect(toast.dismiss).toHaveBeenCalledWith(pending);
	});

	it('is one pending toast however often the node loses sight of it', async () => {
		justSent();
		const operation = await sent({});
		for (const state of [NOT_FOUND, PENDING, NOT_FOUND, PENDING]) {
			operation.observed(state);
		}
		expect(toast.loading).toHaveBeenCalledOnce();
		expect(toast.dismiss).not.toHaveBeenCalled();
	});

	it('says at once that one was dropped or reverted', async () => {
		justSent();
		const dropped = await sent({});
		dropped.observed({inclusion: 'Dropped', final: false});
		expect(toast.error).toHaveBeenCalledOnce();
		stop?.();
		const reverted = await sent({});
		reverted.observed(REVERTED);
		expect(toast.error).toHaveBeenCalledTimes(2);
	});

	it('waits for what is left of its time after a reload', async () => {
		justSent(1000 + NOT_FOUND_YET_MS - 60_000);
		await sent({}, {before: NOT_FOUND});
		expect(toast.error).not.toHaveBeenCalled();
		vi.advanceTimersByTime(60_000);
		expect(toast.error).toHaveBeenCalledOnce();
	});

	it('is an error at once after a reload long after', async () => {
		justSent(1000 + NOT_FOUND_YET_MS);
		await sent({}, {before: NOT_FOUND});
		expect(toast.error).toHaveBeenCalledOnce();
	});

	it('says nothing of one that was removed meanwhile', async () => {
		justSent();
		const operation = await sent({});
		operation.observed(NOT_FOUND);
		operation.remove();
		vi.advanceTimersByTime(2 * NOT_FOUND_YET_MS);
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('says nothing of one whose account went meanwhile', async () => {
		justSent();
		const operation = await sent({});
		operation.observed(NOT_FOUND);
		stop?.();
		stop = undefined;
		vi.advanceTimersByTime(2 * NOT_FOUND_YET_MS);
		expect(toast.error).not.toHaveBeenCalled();
	});
});
