import {isLocalDevChainId} from '#lib/core/connection/dev-chain-id.js';

/**
 * WHETHER THIS APP GIVES ITS PLAYERS AN ACCOUNT, from `PUBLIC_AUTO_ACCOUNT`.
 *
 * The value is the id of the chain it is meant for, never a plain "true": the
 * account's key is kept unencrypted by one browser, which is fine where the
 * money is worth nothing and nowhere else. A setting copied into a build for
 * another chain therefore stops that build, with the reason on screen, instead
 * of handing its players accounts they can lose.
 *
 * `dev` names every local dev chain at once, whose id may be a new one at each
 * start (`localup`, `DEV_CHAIN_ID=fresh`), and no other chain.
 */
export type AutoAccountSetting = {use: true} | {use: false; error?: string};

export function resolveAutoAccount(params: {
	/** `PUBLIC_AUTO_ACCOUNT` as it is written. */
	setting: string | undefined;
	/** The chain the app is built for. */
	chainId: number;
	/** Whether there is a node the browser's wallet can use. */
	hasNode: boolean;
	/** Whether a faucet API is configured, to get gas from. */
	hasFaucet: boolean;
}): AutoAccountSetting {
	const setting = params.setting?.trim();
	if (!setting) return {use: false};
	const refuse = (why: string): AutoAccountSetting => ({
		use: false,
		error: `PUBLIC_AUTO_ACCOUNT is "${setting}", but ${why}`,
	});
	if (setting === 'dev') {
		if (!isLocalDevChainId(params.chainId))
			return refuse(
				`this app is built for chain ${params.chainId}, which is not a local dev chain.`,
			);
	} else if (setting !== String(params.chainId))
		return refuse(
			`this app is built for chain ${params.chainId}. It has to name that chain, and only a chain whose money is worth nothing.`,
		);
	if (!params.hasNode)
		return refuse(
			"there is no node for the browser's wallet to use. Set PUBLIC_NODE_URL.",
		);
	if (!params.hasFaucet)
		return refuse(
			'there is no faucet to get gas from. Set PUBLIC_FAUCET_API to one that asks for no captcha.',
		);
	return {use: true};
}
