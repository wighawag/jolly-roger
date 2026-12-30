import type {PublicClient} from 'viem';
import {claimViaApi} from '#lib/core/ui/faucet/faucet-actions.js';

/** Why a player could not be made ready. Its message is said to them as it is. */
export class AutoAccountError extends Error {
	override name = 'AutoAccountError';
}

export type FundParams = {
	publicClient: PublicClient;
	/** The faucet's API, resolved for this page. It must ask for no captcha. */
	faucetApi: string;
	chainId: number;
	/** Any account: one the player signed in with is funded the same way. */
	address: `0x${string}`;
	/** The faucet is asked when the account holds less than this. */
	enough: bigint;
	/** Holding this much, a faucet that gives nothing is not a failure. */
	needed: bigint;
	/** Said to the player when there is less than `needed` and none to be had. */
	refusal?: string;
	claim?: typeof claimViaApi;
	/** Between two tries. */
	wait?: (ms: number) => Promise<void>;
};

const TRIES = 5;

/**
 * Sees that an account holds enough, asking a faucet when it does not.
 *
 * ASKED AGAIN WHEN IT SAYS NO, because a faucet serves one address of a house at
 * a time, and friends start together: a few seconds later it says yes. A faucet
 * that cannot be reached at all is asked twice only: that is a page it does not
 * allow (CORS) or a wrong address, and a player should not wait for either.
 */
export async function fundAccount(params: FundParams): Promise<void> {
	const {publicClient, address, enough, needed, claim = claimViaApi} = params;
	const wait =
		params.wait ??
		((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	// asked of the chain, never of a store: it may not have looked yet, and a
	// claim that was not needed is refused by a faucet that counts them
	let held = await publicClient.getBalance({address});
	if (held >= enough) return;
	// with enough for now, a faucet that says no is not worth waiting for
	const tries = held >= needed ? 1 : TRIES;
	for (let tried = 1; ; tried++) {
		try {
			await claim({
				publicClient,
				apiBase: params.faucetApi,
				address,
				chainId: params.chainId,
			});
			break;
		} catch (error) {
			// The money may be there all the same: a claim whose receipt was waited
			// for too long, or another tab's, for which this one was refused.
			held = await publicClient.getBalance({address});
			if (held >= needed) {
				console.warn('the faucet gave nothing, and there is enough', error);
				return;
			}
			// what `fetch` throws when there was no answer at all
			const unreachable = error instanceof TypeError;
			if (tried >= (unreachable ? 2 : tries)) {
				console.error('the faucet gave nothing', error);
				throw new AutoAccountError(
					params.refusal ??
						'Your account could not be made ready. Try again in a moment.',
				);
			}
			console.warn('the faucet is asked again in a moment', error);
			// not all at the same moment
			await wait(2_500 + Math.random() * 4_000);
		}
	}
	// A node behind the one that saw the claim mined still says the old balance,
	// and would refuse the transaction this was for.
	for (let i = 0; i < 20; i++) {
		if ((await publicClient.getBalance({address})) > held) return;
		await wait(500);
	}
}
