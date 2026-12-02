/**
 * WHICH CHAIN IDS ARE A LOCAL DEV CHAIN'S.
 *
 * 31337 and 1337 (what hardhat, anvil and ganache use by default), and the
 * convention range rocketh defines for a dev node started with a fresh id on
 * every start (`DEV_CHAIN_ID=fresh`): `31337` followed by ten digits of seconds
 * since 2026-01-01 UTC. A convention, not a registration: no public network
 * uses an id in it today.
 *
 * The two range constants are COPIED from rocketh (`LOCAL_DEV_CHAIN_ID_RANGE_START`
 * and `LOCAL_DEV_CHAIN_ID_RANGE_END` in the `rocketh` package), rather than
 * imported: the web app does not depend on rocketh, and two numbers are not
 * worth a dependency. They are part of rocketh's published contract (ADR 0020
 * there), so they do not move; the test pins them.
 */

/** The first id of rocketh's local dev range. */
export const LOCAL_DEV_CHAIN_ID_RANGE_START = 313370000000000;

/** The last id of rocketh's local dev range. */
export const LOCAL_DEV_CHAIN_ID_RANGE_END = 313379999999999;

/** The ids dev nodes use when nobody chose one. */
export const DECLARED_LOCAL_DEV_CHAIN_IDS: readonly number[] = [31337, 1337];

/** True for an id inside rocketh's local dev range (a fresh dev chain id). */
export function isInLocalDevChainIdRange(id: number): boolean {
	return (
		Number.isSafeInteger(id) &&
		id >= LOCAL_DEV_CHAIN_ID_RANGE_START &&
		id <= LOCAL_DEV_CHAIN_ID_RANGE_END
	);
}

/** True for 31337, 1337, or an id inside the local dev range. */
export function isLocalDevChainId(id: number): boolean {
	return (
		DECLARED_LOCAL_DEV_CHAIN_IDS.includes(id) || isInLocalDevChainIdRange(id)
	);
}
