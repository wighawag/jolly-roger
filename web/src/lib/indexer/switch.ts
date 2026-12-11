/**
 * THE INDEXER'S ONE SWITCH: `PUBLIC_INDEXER_ENABLED` (declared in `./indexer.env.ts`).
 *
 * On only when it is `true`. Off, the app composes nothing indexed: no worker
 * starts, and every read is the direct one (eth_call), so a project can run on
 * the chain's RPC alone (jolly-roger's sepolia build, `web/.env.sepolia`).
 *
 * The composing module reads the variable (through `#lib/kit/env.js`) and
 * passes its value here; this module reads no environment, so a test names the
 * value it wants.
 */
export function indexerEnabled(value: string | undefined): boolean {
	return value === 'true';
}
