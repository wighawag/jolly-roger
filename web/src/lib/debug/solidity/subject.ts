import {
	calledIn,
	refusedCalls,
	type Called,
	type RefusedCall,
} from '#lib/core/connection/refused-calls.js';
import type {Context} from '#lib/context/types.js';
import {ENABLED} from './enabled';
import {nodeOf} from './node';

/** What is debugged: a transaction that was mined, or a call that was never sent. */
export type Subject = {transaction: `0x${string}`} | {refused: RefusedCall};

export type About = {
	/** A transaction that failed. */
	transaction?: `0x${string}`;
	/** What was called and refused, or the error that says so. */
	refused?: Called | string;
	/** When it was asked, for one who knows: what was refused before is another. */
	since?: number;
};

/**
 * What a button beside a failure would open, or `undefined` when there is nothing to
 * open and so no button.
 */
export function subjectOf(
	world: Pick<Context, 'connection' | 'publicClient' | 'ownWorld'>,
	{transaction, refused, since}: About,
): Subject | undefined {
	if (!ENABLED || !nodeOf(world)) return undefined;
	if (transaction) return {transaction};
	const called = typeof refused === 'string' ? calledIn(refused) : refused;
	const found =
		called && refusedCalls.find(called, world.connection.provider, since);
	return found && {refused: found};
}
