import {blockTimeMsOf, type ChainWithBlockTime} from './block-time';

/**
 * THE TIME ON A CHAIN THAT MAKES BLOCKS ONLY ON DEMAND (`blocksOnDemand` in the
 * chain's properties), such as playnet.
 *
 * On such a chain the last block may be minutes old, and it says nothing of what
 * time it is: a transaction sent now is judged at now, in a block made for it.
 * So the time is the node's, where it says it (`node-time.ts`): the device's clock
 * is only what counts the seconds since. A node that does not say it leaves the
 * device's clock, corrected by what the chain's blocks prove about it:
 *
 * - a block cannot be from the future, so the chain's time is at least the last
 *   block's (a device that is slow is brought up to it);
 * - a block that was not there at the look before was made after that look, so at
 *   that look the chain's time was at most that block's (a device that is fast is
 *   brought back to it, once a block has been seen to arrive).
 *
 * A device whose clock is right is left alone. One that is fast, with a node that
 * does not say the time, stays so until a first block arrives, and what it shows
 * and reads meanwhile is of the future. The contracts still judge by their own
 * blocks.
 *
 * Every other chain has no such clock (`undefined`): its last block IS its time.
 */
export type ChainClock = {
	/** The chain's time right now, in seconds. */
	now(): number;
	/** What the chain declares: measuring blocks made on demand means nothing. */
	readonly blockTimeMs: number;
	/** Whether a block has been seen yet. */
	hasSeenABlock(): boolean;
	/**
	 * How many times the clock was set back. What was read before it was may be
	 * of a time that has not come yet.
	 */
	timesSetBack(): number;
	/** The node's own time, as a request asked and answered at these local times (ms). */
	told(seconds: number, asked: number, answered: number): void;
	/** The latest block, as a request asked and answered at these local times (ms). */
	saw(
		block: {number: number; timestamp: number},
		asked: number,
		answered: number,
	): void;
};

/**
 * A block's time is in whole seconds, so it is up to a second before the moment
 * the block was made. Setting a clock back by less than this is not worth a word.
 */
const WHOLE_SECOND_MS = 1000;

/** The clock of a chain that declares `blocksOnDemand`, and none for another. */
export function createChainClock(
	chain: ChainWithBlockTime | undefined,
): ChainClock | undefined {
	const properties = chain?.properties as
		{blocksOnDemand?: unknown} | undefined;
	if (properties?.blocksOnDemand !== true) return undefined;

	// all in ms, added to the local clock
	let offset = 0;
	let atLeast = -Infinity;
	let atMost = Infinity;
	let latest: {number: number; asked: number} | undefined;
	let wasTold = false;
	let setBack = 0;

	/**
	 * This device's clock is left alone where the bounds allow. Where they do not,
	 * the node's word gives the earlier end, behind by a second and the time its
	 * answer took at most: a transaction sent too early is refused, one sent a
	 * second late is not.
	 */
	function settle() {
		const before = offset;
		offset = Math.max(atLeast, Math.min(atMost, 0));
		if (wasTold && offset !== 0) offset = atLeast;
		if (before - offset >= WHOLE_SECOND_MS) setBack++;
	}

	return {
		now: () => (Date.now() + offset) / 1000,
		blockTimeMs: blockTimeMsOf(chain),
		hasSeenABlock: () => latest !== undefined,
		timesSetBack: () => setBack,
		told(seconds, asked, answered) {
			const low = seconds * 1000 - answered;
			const high = Math.max(low, seconds * 1000 + WHOLE_SECOND_MS - asked);
			// Its answers are in whole seconds, each right to one: together they say
			// more. Where they disagree, the device's clock was changed since.
			const agrees = wasTold && low <= atMost && high >= atLeast;
			atLeast = agrees ? Math.max(atLeast, low) : low;
			atMost = agrees ? Math.min(atMost, high) : high;
			wasTold = true;
			settle();
		},
		saw({number, timestamp}, asked, answered) {
			const floor = timestamp * 1000 - answered;
			let ceiling = Infinity;
			if (!latest || number > latest.number) {
				if (latest) {
					ceiling = timestamp * 1000 + WHOLE_SECOND_MS - latest.asked;
				}
				latest = {number, asked};
			} else if (number === latest.number) {
				latest.asked = Math.max(latest.asked, asked);
			}
			// The node's word is worth more than when a block was seen, which a
			// wallet may serve late: only that no block is of the future stands.
			if (wasTold) {
				atLeast = Math.max(atLeast, floor);
				atMost = Math.max(atMost, atLeast);
				return settle();
			}
			// the tightest are kept: long after a look, a block says little
			atLeast = Math.max(atLeast, floor);
			atMost = Math.min(atMost, ceiling);
			// the device's clock was changed since: only the newest look counts
			if (atLeast > atMost) {
				atLeast = floor;
				atMost = Math.max(floor, ceiling);
			}
			settle();
		},
	};
}

/**
 * The clock of the chain a client reads, for whoever is handed the client and
 * nothing else (a game's chain time, its board). `undefined` for a client of a
 * chain whose last block is its time.
 */
const clocks = new WeakMap<object, ChainClock>();

export function keepChainClock(client: object, clock: ChainClock | undefined) {
	if (clock) clocks.set(client, clock);
}

export function chainClockOf(client: object): ChainClock | undefined {
	return clocks.get(client);
}
