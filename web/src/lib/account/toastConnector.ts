import type {
	MultiAccountDataStore,
	OnchainOperation,
	Schema,
} from './AccountData';
import {toast} from 'svelte-sonner';
import type {TransactionIntentState} from '@etherkit/tx-observer';
import {subscribeToAccountDataMap} from '#lib/core/utils/data/account-data-subscription.js';
import {pendingOperationOverlay} from '#lib/ui/pending-operation/index.js';
import type {OverlayRegistry} from '#lib/core/ui/overlay/index.js';
import {createConnector} from './connector';
import {asShown, notFoundYetFor} from './not-found-yet';

/**
 * Gets a human-readable name for an operation from its metadata
 */
function getOperationName(op: OnchainOperation): string {
	const metadata = op.metadata;
	if (metadata.type === 'functionCall') {
		return metadata.functionName;
	}
	if (metadata.type === 'unknown') {
		return metadata.name;
	}
	return 'Transaction';
}

/**
 * Gets the status type for an operation's observer state.
 *
 * Takes the STATE rather than a whole intent: a toast asks one question about
 * what the observer last said, and the observer's state is stored on the
 * operation, so projecting an intent to read one field off it would be
 * ceremony.
 */
function getStatusType(
	state: TransactionIntentState | undefined,
): 'pending' | 'success' | 'error' {
	if (!state || state.inclusion === 'InMemPool') {
		return 'pending';
	}

	if (state.inclusion === 'NotFound' || state.inclusion === 'Dropped') {
		return 'error';
	}

	if (state.inclusion === 'Included') {
		if (state.outcome === 'Success') {
			return 'success';
		} else {
			return 'error';
		}
	}

	return 'error';
}

/**
 * Gets a descriptive message for the current status
 */
function getStatusMessage(state: TransactionIntentState | undefined): string {
	if (!state || state.inclusion === 'InMemPool') {
		return 'Transaction pending...';
	}

	if (state.inclusion === 'NotFound') {
		return 'Transaction not found';
	}

	if (state.inclusion === 'Dropped') {
		return 'Transaction was dropped';
	}

	if (state.inclusion === 'Included') {
		if (state.outcome === 'Success') {
			return 'Transaction confirmed';
		} else {
			return 'Transaction failed';
		}
	}

	return 'Unknown status';
}

/** Which operations raise a toast: every one, or only those that fail. */
export type OperationToasts = 'all' | 'failures';

/**
 * Creates a connector that shows toast notifications for operations
 * being added and updated in the account data store.
 */
interface OperationToastState {
	/** The toast it shows, or undefined where this state raises none. */
	toastId: string | undefined;
	status: 'pending' | 'success' | 'error';
	inclusion: string;
	final: boolean;
	version: number;
}

export function createToastConnector(params: {
	accountData: MultiAccountDataStore;
	overlays: OverlayRegistry;
	/** How long one not found is still on its way (`notFoundYetMs` of the chain). */
	notFoundYetMs: number;
	/** `'all'` when omitted. The app's to say: `#lib/context/toasts.js`. */
	operations?: OperationToasts;
}) {
	const {
		accountData,
		overlays,
		notFoundYetMs,
		operations: raising = 'all',
	} = params;

	const inspector = overlays.use(pendingOperationOverlay);

	const operationToastStates = new Map<string, OperationToastState>();

	/** Looks again at an operation that is not found yet: nothing else will. */
	const lookAgain = new Map<string, ReturnType<typeof setTimeout>>();

	function stopLookingAgain(key: string) {
		clearTimeout(lookAgain.get(key));
		lookAgain.delete(key);
	}

	/**
	 * Get the next version number for an operation, ensuring unique toast IDs
	 */
	function getNextVersion(key: string): number {
		const state = operationToastStates.get(key);
		return (state?.version ?? 0) + 1;
	}

	/** Close the toast a state showed, if any: `dismiss` with no id closes them all. */
	function dismiss(state: OperationToastState | undefined) {
		if (state?.toastId !== undefined) toast.dismiss(state.toastId);
	}

	/**
	 * Whether an operation in this state raises a toast. A failure does, unless
	 * its sender declared it benign: that means somebody else did it, and is
	 * nothing to tell the user (`OperationDeclaration`, whatever the call is).
	 */
	function raises(
		operation: OnchainOperation,
		status: OperationToastState['status'],
	): boolean {
		return status === 'error'
			? !operation.metadata.failureIsBenign
			: raising === 'all';
	}

	function deleteOperation(key: string) {
		// The handle of the account showing the toast, obtained now: a toast can
		// outlive an account switch, and a handle kept from before it would throw.
		// No handle (no account, or its data not loaded) means nothing to delete.
		accountData.writer()?.removeItem('operations', key);
	}

	// Helper to open modal while keeping toast visible
	function openModalAndKeepToast(key: string, event: MouseEvent) {
		// Prevent default to stop sonner from dismissing the toast
		event.preventDefault();
		// The key, not a copy of the operation: the inspector follows it live.
		inspector.open(key);
	}

	function renderErrorToast(
		key: string,
		operation: OnchainOperation,
		toastId: string,
	) {
		const operationName = getOperationName(operation);
		const state = operation.state;
		const inclusion = state?.inclusion ?? 'Unknown';
		// A boolean now, not a block timestamp whose mere presence meant final.
		const isFinal = state?.final === true;
		const message = getStatusMessage(state);

		if (inclusion === 'Dropped' && isFinal) {
			toast.error(operationName, {
				description: message,
				id: toastId,
				duration: Infinity,
				action: {
					label: 'Dismiss',
					onClick: () => deleteOperation(key),
				},
			});
		} else {
			toast.error(operationName, {
				description: message,
				id: toastId,
				duration: Infinity,
				action: {
					label: 'Inspect',
					onClick: (event) => openModalAndKeepToast(key, event),
				},
			});
		}
	}

	function showToast(key: string, stored: OnchainOperation) {
		stopLookingAgain(key);
		const now = Date.now();
		const wait = notFoundYetFor(stored, now, notFoundYetMs);
		if (wait > 0) {
			lookAgain.set(
				key,
				setTimeout(() => showToast(key, stored), wait),
			);
		}
		const operation = asShown(stored, now, notFoundYetMs);

		const operationName = getOperationName(operation);
		const state = operation.state;
		const statusType = getStatusType(state);
		const message = getStatusMessage(state);
		const currentInclusion = state?.inclusion ?? '';
		const currentFinal = state?.final === true;

		const existing = operationToastStates.get(key);

		// Skip if status AND inclusion AND final haven't changed
		// (prevents duplicate toasts but allows NotFound→Dropped transitions and Dropped non-final→final)
		if (
			existing?.status === statusType &&
			existing?.inclusion === currentInclusion &&
			existing?.final === currentFinal
		) {
			return;
		}
		// Pending is one toast, however often the node loses sight of it
		if (existing?.status === 'pending' && statusType === 'pending') return;

		// Get version to ensure unique toast IDs under rapid state changes
		const version = getNextVersion(key);

		// Create unique toast ID based on current state and version
		// Version ensures uniqueness even when status/inclusion cycle back to same values
		const toastId =
			statusType === 'error'
				? `${key}-v${version}-${currentInclusion}-${currentFinal ? 'final' : 'pending'}`
				: `${key}-v${version}-${statusType}`;

		// Dismiss previous toast if ID changed
		if (existing?.toastId !== toastId) dismiss(existing);

		const raised = raises(operation, statusType);
		const toastState: OperationToastState = {
			toastId: raised ? toastId : undefined,
			status: statusType,
			inclusion: currentInclusion,
			final: currentFinal,
			version,
		};

		// NOT MADE, rather than made and hidden: making one lays the page out.
		if (!raised) {
			operationToastStates.set(key, toastState);
			return;
		}

		if (statusType === 'pending') {
			toast.loading(operationName, {
				description: message,
				id: toastId,
			});
			operationToastStates.set(key, toastState);
		} else if (statusType === 'success') {
			toast.success(operationName, {
				description: message,
				id: toastId,
			});
			operationToastStates.set(key, toastState);
		} else if (statusType === 'error') {
			renderErrorToast(key, operation, toastId);
			operationToastStates.set(key, toastState);
		} else {
			toast.warning(operationName, {
				description: message,
				id: toastId,
			});
			operationToastStates.set(key, toastState);
		}
	}

	function handleOperationRemoved(key: string) {
		stopLookingAgain(key);
		dismiss(operationToastStates.get(key));
		operationToastStates.delete(key);
	}

	function clearAllToasts() {
		for (const key of [...lookAgain.keys()]) stopLookingAgain(key);
		for (const state of operationToastStates.values()) {
			dismiss(state);
		}
		operationToastStates.clear();
	}

	return createConnector(() => {
		const unsubscribe = subscribeToAccountDataMap<Schema, 'operations'>({
			accountData,
			mapKey: 'operations',
			handlers: {
				onAdded: (key, item) => {
					showToast(key, item);
				},
				onUpdated: (key, item) => {
					showToast(key, item);
				},
				onRemoved: (key) => {
					handleOperationRemoved(key);
				},
				onClear: () => {
					clearAllToasts();
				},
				onInitialData: (operations) => {
					for (const [key, operation] of Object.entries(operations)) {
						const statusType = getStatusType(operation.state);
						// One that already succeeded is not announced again on load
						if (statusType !== 'success' && !operationToastStates.has(key)) {
							showToast(key, operation);
						}
					}
				},
			},
		});

		return () => {
			unsubscribe();
			clearAllToasts();
		};
	});
}
