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
 */

/** Twelve times, three seconds apart: about three Ethereum blocks. */
export const JUST_FUNDED_RETRIES = 12;
export const JUST_FUNDED_PAUSE_MS = 3_000;

export const justFundedPause = () =>
	new Promise<void>((resolve) => setTimeout(resolve, JUST_FUNDED_PAUSE_MS));

/**
 * `ask`, again while a node refuses it for want of funds, when the account that
 * pays was `justFunded`; once otherwise.
 */
export async function askOnceFunded<T>(
	justFunded: boolean | undefined,
	ask: () => Promise<T>,
): Promise<T> {
	// BOUNDED by the retries
	for (let left = justFunded ? JUST_FUNDED_RETRIES : 0; ; left--) {
		try {
			return await ask();
		} catch (error) {
			if (left <= 0 || !isInsufficientFundsFailure(error)) throw error;
			await justFundedPause();
		}
	}
}
