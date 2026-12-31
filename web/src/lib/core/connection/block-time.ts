/**
 * HOW LONG A CHAIN TAKES TO MAKE A BLOCK: its declared `averageBlockTimeMs`
 * (the chain's `properties` in the deployment, `KnownChainProperties`), or
 * Ethereum's twelve seconds where it declares none. Whatever waits for the
 * chain sizes its wait by it, so that one setting serves them all.
 */
export const DEFAULT_BLOCK_TIME_MS = 12_000;

/** A chain, as far as its block time goes. */
export type ChainWithBlockTime = {readonly properties?: unknown};

export function blockTimeMsOf(chain: ChainWithBlockTime | undefined): number {
	const declared = (
		chain?.properties as {averageBlockTimeMs?: unknown} | undefined
	)?.averageBlockTimeMs;
	return typeof declared === 'number' && declared > 0
		? declared
		: DEFAULT_BLOCK_TIME_MS;
}

/**
 * How often a client asks whether a transaction is in a block: twice a block,
 * between half a second and viem's own 4 seconds. viem would work it out the same
 * way, but from a `blockTime` that the deployment's chain does not carry, so a
 * player waited 4 seconds for each transaction of a chain that takes one.
 */
export function pollingIntervalOf(chain: ChainWithBlockTime | undefined) {
	return Math.min(Math.max(blockTimeMsOf(chain) / 2, 500), 4_000);
}
