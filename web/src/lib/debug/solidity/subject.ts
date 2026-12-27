import {
	refusedCalls,
	type RefusedCall,
} from '#lib/core/connection/refused-calls.js';
import {ENABLED} from './enabled';

/** What is debugged: a transaction that was mined, or a call that was never sent. */
export type Subject = {transaction: `0x${string}`} | {refused: RefusedCall};

/**
 * What a button beside a failure would open, or `undefined` when there is nothing to
 * open and so no button.
 */
export function subjectOf(about: {
	/** A transaction that failed. */
	transaction?: `0x${string}`;
	/** A text that names the contract that refused a call: an error, or its address. */
	refusedIn?: string;
}): Subject | undefined {
	if (!ENABLED) return undefined;
	if (about.transaction) return {transaction: about.transaction};
	const refused = about.refusedIn && refusedCalls.in(about.refusedIn);
	return refused ? {refused} : undefined;
}
