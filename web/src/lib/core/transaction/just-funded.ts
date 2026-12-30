import {
	blockTimeMsOf,
	type ChainWithBlockTime,
} from '#lib/core/connection/block-time.js';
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
 * {@link JustFunded} says both: when the money came and how long it may be
 * unseen, or undefined for an account nobody funded. The estimate, the balance
 * and the send of one transaction are given the same one, so that they share one
 * wait.
 */
export type JustFunded = {
	/** When the money came (ms). */
	readonly at: number;
	/** How long a node may not have seen it (ms). */
	readonly within: number;
};

/** The least time, whatever the chain: nodes lag behind a fast one too. */
const LEAST_MS = 10_000;

/** Funded now, on this chain: three of its blocks, 36 seconds on Ethereum. */
export function justFundedOn(
	chain: ChainWithBlockTime | undefined,
): JustFunded {
	return {
		at: Date.now(),
		within: Math.max(3 * blockTimeMsOf(chain), LEAST_MS),
	};
}

export const JUST_FUNDED_PAUSE_MS = 3_000;

/** Whether a node may still not have seen what was given. */
export function mayBeUnseen(funded: JustFunded | undefined): boolean {
	return (
		funded !== undefined && Math.abs(Date.now() - funded.at) < funded.within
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
	justFunded: JustFunded | undefined,
	ask: () => Promise<T>,
	wanted: () => boolean = () => true,
): Promise<T> {
	// BOUNDED by the time since it was funded
	for (;;) {
		if (!wanted()) throw new NoLongerWantedError();
		try {
			return await ask();
		} catch (error) {
			if (!mayBeUnseen(justFunded) || !mayBeForWantOfFunds(error)) throw error;
			await justFundedPause();
		}
	}
}
