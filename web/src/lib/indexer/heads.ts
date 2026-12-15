/**
 * THE HEADS THIS TAB'S OWN CHAINS ANNOUNCE: what wakes an indexer at once.
 *
 * An indexer folding a chain it does not control finds a new block on its next
 * poll, and at the tip etherfold rests between polls (`tipIntervalInSeconds`,
 * four by default). A chain that runs in this tab (the offline world's node,
 * `with/embedded-chain`) knows of a block the moment it mines one, so it says so
 * here (`announceHead`), and every indexed store folding that chain wakes its
 * host (`IndexerPort.wake()`, etherfold 0.14), which cuts the rest short. A wake
 * is a hint and never a start: a stopped host stays stopped, and wakes that
 * arrive during one fold cost one more fold, not one each.
 *
 * Nothing announces a remote chain, so its indexer polls with its rest exactly
 * as before: this changes nothing for a chain the tab does not run.
 *
 * Keyed by CHAIN ID, because the two ends never meet: the node is built by the
 * world, the indexed store by the app's composition, which knows the chain only
 * by its deployment (`indexerWorkerFor` records the id on the worker it picks).
 * One registry per tab (`tabHeads`); a test makes its own (`createHeads`).
 */

/** Subscribe to "a new head exists" on one chain; returns the unsubscribe. */
export type WakeSource = (wake: () => void) => () => void;

export type Heads = {
	/** A chain this tab runs mined a block (or moved its head any other way). */
	announce(chainId: number): void;
	/** The wake source of one chain: called on each announced head. */
	of(chainId: number): WakeSource;
};

export function createHeads(): Heads {
	const listeners = new Map<number, Set<() => void>>();
	return {
		announce(chainId) {
			const set = listeners.get(chainId);
			if (!set) return;
			for (const listener of [...set]) {
				try {
					listener();
				} catch {
					// a hint: one listener's failure is not the chain's, nor another's
				}
			}
		},
		of(chainId) {
			return (wake) => {
				let set = listeners.get(chainId);
				if (!set) listeners.set(chainId, (set = new Set()));
				set.add(wake);
				return () => {
					set.delete(wake);
					// only this set: a stale unsubscribe never drops a newer one
					if (set.size === 0 && listeners.get(chainId) === set) {
						listeners.delete(chainId);
					}
				};
			};
		},
	};
}

/** This tab's registry: the embedded node announces into it, `createIndexed` listens by default. */
export const tabHeads: Heads = createHeads();

/** Announce a head of a chain this tab runs, to `tabHeads`. */
export function announceHead(chainId: number): void {
	tabHeads.announce(chainId);
}
