import {causeChain, textOf} from './error-chain';
import {isInsufficientFundsFailure} from './insufficient-funds-failure';

/**
 * FUNDS JUST GIVEN MAY NOT BE SEEN YET.
 *
 * A public RPC is many nodes. The one asked to take an account's first
 * transaction may not have the block that funded it (a faucet's claim, a
 * stipend), and refuses it for want of funds although the money is there (found
 * on Sepolia). Nothing was sent then, so it is asked again.
 *
 * ONLY FOR AN ACCOUNT KNOWN TO HAVE JUST BEEN FUNDED, or somebody who has
 * nothing waits all this time to be told so. And only for a key the app signs
 * with itself: asking a wallet again prompts its user again.
 *
 * `fundedAt` (ms) says both: when the money came, or undefined for an account
 * nobody funded. The estimate, the balance and the send of one transaction are
 * given the same one, so that they share one wait.
 */

/** About three Ethereum blocks. */
export const JUST_FUNDED_MS = 36_000;
export const JUST_FUNDED_PAUSE_MS = 3_000;

/** Whether a node may still not have seen what was given at `fundedAt`. */
export function mayBeUnseen(fundedAt: number | undefined): boolean {
	return (
		fundedAt !== undefined && Math.abs(Date.now() - fundedAt) < JUST_FUNDED_MS
	);
}

export const justFundedPause = () =>
	new Promise<void>((resolve) => setTimeout(resolve, JUST_FUNDED_PAUSE_MS));

/**
 * Whether a refusal may be for want of funds. More than
 * {@link isInsufficientFundsFailure}: geth caps the gas it estimates with at
 * what the balance pays for, so to an account it sees with nothing it answers
 * "gas required exceeds allowance (0)" (publicnode's Sepolia, measured). Not
 * proof, since a call that needs more than a block's gas is told the same.
 */
export function mayBeForWantOfFunds(error: unknown): boolean {
	return (
		isInsufficientFundsFailure(error) ||
		causeChain(error).some((level) =>
			/gas required exceeds allowance/i.test(textOf(level)),
		)
	);
}

/** Thrown instead of asking (again) for what is not wanted any more. */
export class NoLongerWantedError extends Error {
	constructor() {
		super('Not sent: it is not wanted any more.');
		this.name = 'NoLongerWantedError';
	}
}

/**
 * `ask`, again while a node refuses it for want of funds it may not have seen
 * yet; once for an account nobody funded. `wanted` is read before each: the
 * account may be another one by then.
 */
export async function askOnceFunded<T>(
	fundedAt: number | undefined,
	ask: () => Promise<T>,
	wanted: () => boolean = () => true,
): Promise<T> {
	// BOUNDED by the time since `fundedAt`
	for (;;) {
		if (!wanted()) throw new NoLongerWantedError();
		try {
			return await ask();
		} catch (error) {
			if (!mayBeUnseen(fundedAt) || !mayBeForWantOfFunds(error)) throw error;
			await justFundedPause();
		}
	}
}
