import type {PublicClient} from 'viem';
import {
	claimViaApi,
	FaucetApiError,
} from '#lib/core/ui/faucet/faucet-actions.js';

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
	/** At most this many tries, where fewer are wanted; 0 only looks. */
	tries?: number;
	/** Not asked again when it says to come back later than it is waited for. */
	takesNo?: boolean;
	claim?: typeof claimViaApi;
	/** Between two tries. */
	wait?: (ms: number) => Promise<void>;
};

const TRIES = 5;
/** About as long as they take together. */
const FIRST_ROUND = 25_000;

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
	const tries = Math.min(held >= needed ? 1 : TRIES, params.tries ?? TRIES);
	const refused = (cause?: unknown) =>
		new AutoAccountError(
			params.refusal ??
				'Your account could not be made ready. Try again in a moment.',
			{cause},
		);
	if (tries === 0) {
		if (held >= needed) return;
		throw refused();
	}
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
			const later =
				params.takesNo &&
				error instanceof FaucetApiError &&
				(error.retryAfter ?? 0) * 1000 > FIRST_ROUND;
			if (later || tried >= (unreachable ? Math.min(2, tries) : tries)) {
				console.error('the faucet gave nothing', error);
				throw refused(error);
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

/** What comes after that is seen in the account, by the next action. */
function inTime<T>(claim: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	const tooLong = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new Error('the faucet did not answer in time')),
			PATIENCE,
		);
	});
	return Promise.race([claim, tooLong]).finally(() => clearTimeout(timer));
}

/** Between two times a faucet that refused is asked again: doubled each time. */
const FIRST_PAUSE = 5_000;
const LONGEST_PAUSE = 5 * 60_000;
/**
 * For a claim that is made again, which holds up what the player is doing: a
 * block of a slow chain, since a claim is over once it is mined.
 */
const PATIENCE = 15_000;
/** It is no failure of their account, which goes on without. */
const NO_GAS = 'No free gas could be got for you for now. Try again later.';

/**
 * `fundAccount`, for a player who can do without the faucet: one with an account
 * of their own, who may pay themselves. What the faucet refuses is handed back
 * rather than thrown, and it is asked again by whatever is done next.
 *
 * NOT BEFORE IT IS WORTH IT, since it stands in front of every action from then
 * on. A faucet that says when to come back (once a day, say) is left alone until
 * then, from its first answer. One that does not is tried a few times at first,
 * as `fundAccount` does, then once each time, after a pause that doubles, and
 * not waited for long. In between only the account is looked at, which may have
 * been filled in another way.
 */
export function createOptionalFund(
	params: {
		fund?: (params: FundParams) => Promise<void>;
		now?: () => number;
	} = {},
): (params: FundParams) => Promise<AutoAccountError | undefined> {
	const {fund = fundAccount, now = Date.now} = params;
	const refusals = new Map<string, {times: number; until: number}>();
	return async (asked) => {
		const account = asked.address.toLowerCase();
		const noted = refusals.get(account);
		const paused = !!noted && now() < noted.until;
		// one that stopped nobody is nothing once its time has come
		const before = paused || noted?.times ? noted : undefined;
		const claim = asked.claim ?? claimViaApi;
		// noted even where the account held enough to go on, which hides it
		let said = 0;
		const request: FundParams = {
			...asked,
			refusal: asked.refusal ?? NO_GAS,
			takesNo: true,
			claim: async (params) => {
				said = 0;
				try {
					return await (before ? inTime(claim(params)) : claim(params));
				} catch (error) {
					if (error instanceof FaucetApiError)
						said = (error.retryAfter ?? 0) * 1000;
					throw error;
				}
			},
		};
		const pauseFor = (times: number, pause: number) =>
			refusals.set(account, {times, until: now() + pause});
		try {
			await fund(before ? {...request, tries: paused ? 0 : 1} : request);
			if (said) pauseFor(before?.times ?? 0, said);
			else if (!paused) refusals.delete(account);
			return undefined;
		} catch (error) {
			if (!(error instanceof AutoAccountError)) throw error;
			if (!paused) {
				const times = (before?.times ?? 0) + 1;
				const pause = Math.min(FIRST_PAUSE * 2 ** (times - 1), LONGEST_PAUSE);
				pauseFor(times, Math.max(pause, said));
			}
			return error;
		}
	};
}
