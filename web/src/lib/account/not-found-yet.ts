import {derived, type Readable} from 'svelte/store';
import type {OnchainOperation} from './AccountData';

/**
 * NOT FOUND, OR NOT FOUND YET.
 *
 * The observer says `NotFound` when the node it asked has never heard of a
 * transaction. For one sent seconds ago that is no news: a public RPC is many
 * nodes, and the one that answers may not be the one that was given it (seen on
 * Sepolia: an error raised, and the transaction mined 9 seconds after it was
 * sent). So a transaction that is young and not found is shown as one nobody has
 * an answer for yet, which is pending, and only one still missing after
 * {@link NOT_FOUND_YET_MS} is shown as missing.
 *
 * ONE RULE FOR EVERY READER, so the toast, the inspector, the transactions page
 * and a pending change laid over the page never disagree. It decides what is
 * SHOWN: the stored state stays what the observer said.
 *
 * NOTHING IS EMITTED WHEN THE TIME IS UP: the state was `NotFound` and still is.
 * Whoever shows an operation has to look again by itself, which
 * {@link operationsAsShown} and the toast connector do.
 */

/** Three minutes: fifteen Ethereum blocks, and soon enough to send it again. */
export const NOT_FOUND_YET_MS = 3 * 60_000;

/**
 * For how much longer (ms) an operation is only not found YET; zero when it is
 * anything else, or has been missing for too long.
 *
 * From the LATEST attempt: one sent again is young again. A time of sending in
 * the future means the clock was set back since, and is believed only as far as
 * the same three minutes, or a lost transaction would be pending until then.
 */
export function notFoundYetFor(
	operation: OnchainOperation,
	now: number,
): number {
	if (operation.state?.inclusion !== 'NotFound') return 0;
	let sent = 0;
	for (const attempt of operation.attempts ?? []) {
		sent = Math.max(sent, attempt.broadcastTimestampMs || 0);
	}
	const age = now - sent;
	return Math.abs(age) < NOT_FOUND_YET_MS ? NOT_FOUND_YET_MS - age : 0;
}

/** The operation as it is shown: with no state while it is not found yet. */
export function asShown(
	operation: OnchainOperation,
	now: number,
): OnchainOperation {
	return notFoundYetFor(operation, now) > 0
		? {...operation, state: undefined}
		: operation;
}

/** The operations as they are shown, looked at again when a wait is over. */
export function operationsAsShown(
	operations: Readable<Record<string, OnchainOperation>>,
): Readable<Record<string, OnchainOperation>> {
	return derived(operations, ($operations, set) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const show = () => {
			const now = Date.now();
			let next = Infinity;
			const shown: Record<string, OnchainOperation> = {};
			for (const [key, operation] of Object.entries($operations)) {
				shown[key] = asShown(operation, now);
				next = Math.min(next, notFoundYetFor(operation, now) || Infinity);
			}
			if (next !== Infinity) timer = setTimeout(show, next);
			set(shown);
		};
		show();
		return () => clearTimeout(timer);
	});
}

/** {@link operationsAsShown}, for one operation. */
export function operationAsShown(
	operation: Readable<OnchainOperation | undefined>,
): Readable<OnchainOperation | undefined> {
	const only = derived(
		operation,
		($operation): Record<string, OnchainOperation> =>
			$operation ? {it: $operation} : {},
	);
	return derived(operationsAsShown(only), ($shown) => $shown.it);
}
