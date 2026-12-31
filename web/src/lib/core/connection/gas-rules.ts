import type {JSONValue} from '#lib/deployments-store.js';

/**
 * WHICH GAS PRICES A CHAIN CHARGES: those before Ethereum's Glamsterdam upgrade,
 * or those after it.
 *
 * Glamsterdam makes new state several times dearer (EIP-8037, EIP-8038): a new
 * storage slot costs about 110,000 gas where it cost 22,100, a new account
 * 183,600 where it cost 25,000. So a gas figure that is written down (a limit a
 * game declares, the gas a credit stands for) is right on one side of the
 * upgrade only, and each chain takes it at its own time, or never.
 *
 * WHEN is known in one of two ways:
 *
 * - the time is declared: `glamsterdamTime` in the chain's properties, in unix
 *   seconds, or one of the {@link GLAMSTERDAM_TIMES} below. The answer is then
 *   the clock's, and can be given for a later moment: a transaction signed today
 *   to be sent tomorrow is given tomorrow's limit;
 * - nothing is declared: the chain's blocks say it. Since the upgrade every
 *   header carries the hash of its block's access list (EIP-7928), and `look`
 *   asks for the latest one. That only ever says what is true now.
 *
 * An L2 takes such an upgrade in a version of its own, possibly at prices of its
 * own (Base says so). A game that runs there measures its own figures there.
 */
export type GasRules = {
	/** Whether a transaction sent then (unix seconds; now, unless said) pays the new prices. */
	repriced(at?: number): boolean;
	/**
	 * Ask the chain, where nothing is declared: before spending gas on a figure
	 * that depends on the answer. It never throws, and it does not wait long: a
	 * node that says nothing leaves the answer as it was.
	 */
	look(client: LatestBlockReader): Promise<void>;
};

/** What `look` needs of a public client. */
export type LatestBlockReader = {
	getBlock(params: {blockTag: 'latest'}): Promise<unknown>;
};

type ChainWithProperties = {
	id?: number;
	properties?: Record<string, JSONValue>;
};

/** The upgrade's time on the chains that have announced it, in unix seconds. */
export const GLAMSTERDAM_TIMES: Readonly<Record<number, number>> = {
	// Ethereum: 2027-01-26 14:40:23 UTC (epoch 505,600)
	1: 1800974423,
	// Sepolia: 2026-10-06 13:53:36 UTC
	11155111: 1791294816,
	// Hoodi: 2026-12-15 19:12:24 UTC
	560048: 1797361944,
};

/** How long an answer of `look` stands, while it is still "not yet". */
const LOOK_STANDS_MS = 60_000;
/** How long `look` waits for the node. */
const LOOK_TIMEOUT_MS = 2_000;

/** The upgrade's time on a chain, if anybody has said it. */
function glamsterdamTimeOf(chain: ChainWithProperties): number | undefined {
	const declared = chain.properties?.glamsterdamTime;
	// a string too: deployments carry numbers either way
	const time =
		typeof declared === 'number' || typeof declared === 'string'
			? Number(declared)
			: NaN;
	if (declared !== '' && Number.isFinite(time) && time >= 0) return time;
	return chain.id === undefined ? undefined : GLAMSTERDAM_TIMES[chain.id];
}

export function createGasRules(
	chain: ChainWithProperties | undefined,
	/** The clock, in ms. */
	now: () => number = Date.now,
): GasRules {
	const time = chain && glamsterdamTimeOf(chain);
	if (time !== undefined) {
		return {
			repriced: (at = now() / 1000) => at >= time,
			look: async () => {},
		};
	}

	let seen = false;
	let lookedAt = -Infinity;
	let looking: Promise<void> | undefined;

	async function ask(client: LatestBlockReader) {
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const block = (await Promise.race([
				client.getBlock({blockTag: 'latest'}),
				new Promise((resolve) => {
					timer = setTimeout(resolve, LOOK_TIMEOUT_MS);
				}),
			])) as {blockAccessListHash?: unknown} | null | undefined;
			if (!block) return;
			lookedAt = now();
			// An upgrade is not undone, and a node behind the others is not news.
			if (block.blockAccessListHash) seen = true;
		} catch {
			// Nothing is known that was not known before.
		} finally {
			clearTimeout(timer);
			looking = undefined;
		}
	}

	return {
		repriced: () => seen,
		look(client) {
			if (seen || now() - lookedAt < LOOK_STANDS_MS) return Promise.resolve();
			return (looking ??= ask(client));
		},
	};
}

const known = new Map<string, GasRules>();

/**
 * The rules of the chain an app runs on: ONE object per chain, so that whoever
 * looked, looked for all (the credits' price and a game's limits).
 */
export function gasRulesOf(chain: ChainWithProperties | undefined): GasRules {
	const key = `${chain?.id}:${chain && glamsterdamTimeOf(chain)}`;
	let rules = known.get(key);
	if (!rules) known.set(key, (rules = createGasRules(chain)));
	return rules;
}
