import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {createAccountData} from '../../../src/lib/account/AccountData';
import {createToastConnector} from '../../../src/lib/account/toastConnector';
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
});

/** The connector over the real store, connected, with one operation sent. */
async function sent(
	declared: Record<string, unknown>,
	options?: {before?: State},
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

	const connector = createToastConnector({accountData, overlays});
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
	return {observed: (state: State) => patch(key, state)};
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
