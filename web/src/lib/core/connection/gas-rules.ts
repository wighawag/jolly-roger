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
 * WHEN is known in two ways:
 *
 * - the time is declared: `glamsterdamTime` in the chain's properties, in unix
 *   seconds, or one of the {@link GLAMSTERDAM_TIMES} below. The answer can then be
 *   given for a later moment: a transaction signed today to be sent tomorrow is
 *   given tomorrow's limit;
 * - the chain's blocks say it: since the upgrade every header carries the hash of
 *   its block's access list (EIP-7928), and `look` asks for the latest one. That
 *   only ever says what is true now, and it is all there is where nothing is
 *   declared. Where a time is, the block has the last word on it, because the
 *   device's clock may be wrong and the chain goes by its own.
 *
 * An L2 takes such an upgrade in a version of its own, possibly at prices of its
 * own (Base says so). A game that runs there measures its own figures there.
 */
export type GasRules = {
	/**
	 * The time on the chain, in unix seconds, as far as its upgrade is concerned:
	 * the device's clock, brought up to the latest block seen if it is slow, and
	 * held just before the upgrade while the block just looked at does not have it.
	 */
	now(): number;
	/** Whether a transaction sent then (unix seconds; now, unless said) pays the new prices. */
	repriced(at?: number): boolean;
	/**
	 * Look at the chain's latest block, before spending gas on a figure that
	 * depends on it. An answer stands for a minute, unless it is asked `again`, and
	 * for good once the chain has upgraded. It never throws, and it does not wait
	 * long: a node that says nothing leaves the answer as it was.
	 */
	look(client: LatestBlockReader, again?: 'again'): Promise<void>;
	/**
	 * Look now, and every {@link FOLLOW_MS} where only the blocks can say it: for
	 * what a page shows for hours. Returns how to stop.
	 */
	follow(client: LatestBlockReader): () => void;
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
/** How often `follow` looks. */
const FOLLOW_MS = 600_000;
/** How long `look` waits for the node, and the first time, when nothing is known. */
const LOOK_TIMEOUT_MS = 2_000;
const FIRST_LOOK_TIMEOUT_MS = 5_000;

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
	/** The device's clock, in ms. */
	clock: () => number = () => Date.now(),
): GasRules {
	const time = chain && glamsterdamTimeOf(chain);

	/** Whether a block was seen that has the upgrade. */
	let upgraded = false;
	/** Whether the latest block seen did not: said of the moment it was looked at. */
	let notYet = false;
	/** How far the device's clock is behind the latest block seen, in seconds. */
	let slowBy = 0;
	let lookedAt = -Infinity;
	let looking: Promise<void> | undefined;

	function now() {
		const seconds = clock() / 1000 + slowBy;
		const held = notYet && clock() - lookedAt < LOOK_STANDS_MS;
		return held && time !== undefined ? Math.min(seconds, time - 1) : seconds;
	}
	const repriced = (at = now()) =>
		upgraded || (time !== undefined && at >= time);

	/** Late or not: a block says the same whenever it is heard. */
	function saw(block: {
		blockAccessListHash?: unknown;
		timestamp?: bigint | number;
	}) {
		lookedAt = clock();
		const madeAt = Number(block.timestamp ?? 0);
		// Never less than a block before proved: a node may be behind the others.
		slowBy = Math.max(slowBy, madeAt - lookedAt / 1000);
		// By its time too, where one is declared: a node may leave out a field it
		// does not know. And an upgrade is not undone.
		if (block.blockAccessListHash || (time !== undefined && madeAt >= time)) {
			upgraded = true;
		}
		notYet = !upgraded;
	}

	async function ask(client: LatestBlockReader) {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const wait = lookedAt < 0 ? FIRST_LOOK_TIMEOUT_MS : LOOK_TIMEOUT_MS;
		try {
			const answer = client.getBlock({blockTag: 'latest'}).then((block) => {
				if (block) saw(block);
			});
			await Promise.race([
				// a node that fails says nothing, now or later
				answer.catch(() => {}),
				new Promise((resolve) => {
					timer = setTimeout(resolve, wait);
				}),
			]);
		} catch {
			// not even a client that can ask
		} finally {
			clearTimeout(timer);
		}
	}

	function look(client: LatestBlockReader, again?: 'again') {
		if (upgraded) return Promise.resolve();
		if (!again && clock() - lookedAt < LOOK_STANDS_MS) return Promise.resolve();
		return (looking ??= ask(client).finally(() => {
			looking = undefined;
		}));
	}

	return {
		now,
		repriced,
		look,
		follow(client) {
			void look(client);
			if (time !== undefined) return () => {};
			const timer = setInterval(() => {
				if (upgraded) clearInterval(timer);
				else void look(client);
			}, FOLLOW_MS);
			return () => clearInterval(timer);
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
