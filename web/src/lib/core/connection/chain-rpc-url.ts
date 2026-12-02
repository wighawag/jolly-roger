import {isInLocalDevChainIdRange} from './dev-chain-id';

/**
 * THE RPC URL A WALLET IS GIVEN FOR A CHAIN, one distinct URL per fresh dev
 * chain id.
 *
 * MetaMask REFUSES `wallet_addEthereumChain` for a new chain id whose RPC URL
 * another network already uses (-32603 "Could not add network that points to
 * same RPC endpoint as existing network"), measured with F32's question 8. A
 * dev node started with a fresh id on every start (`DEV_CHAIN_ID=fresh`)
 * answers on the same port each time, so without this its second id never
 * reaches the wallet at all.
 *
 * The rule, the same as rocketh-export's for the URLs it exports: for an id in
 * the local dev range, set the `chainId` query parameter to the id (decimal),
 * through the `URL` API so the host, a path such as `/rpc` and any other query
 * parameter are kept. The QUERY and not the path, because purgatory (in front of
 * the dev node) routes only `/` and `/rpc`, while a query reaches `/` on
 * purgatory and on the node alike. 31337 and 1337 keep their URL exactly as
 * given, so the networks users already added keep matching and the default
 * (no fresh id) changes nothing.
 *
 * Here because `establishRemoteConnection` replaces the exported URL with
 * PUBLIC_CHAIN_INFO_NODE_URL when it is set, which would otherwise drop the
 * query rocketh-export put there. Expects a resolved URL (after
 * `resolveURLForThisPage`); one it cannot parse is returned as given.
 */
export function chainRpcUrlForWallet(
	url: string | undefined,
	chainId: number,
): string | undefined {
	if (url === undefined || !isInLocalDevChainIdRange(chainId)) return url;
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return url;
	}
	parsed.searchParams.set('chainId', String(chainId));
	return parsed.toString();
}
