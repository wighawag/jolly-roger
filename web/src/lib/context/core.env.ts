import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The variables the app's core context reads (`./core.ts`): the chain, the
 * wallet setup and the hosted sign-in, gathered by `src/env.ts`.
 */
export const variables = defineEnvVars({
	PUBLIC_NODE_URL: {
		public: true,
		static: true,
		description:
			"The RPC URL the app itself uses; empty means the deployed chain's own rpcUrl.",
	},
	PUBLIC_CHAIN_INFO_NODE_URL: {
		public: true,
		static: true,
		description:
			"The RPC URL handed to the user's wallet (wallet_addEthereumChain); never defaulted from PUBLIC_NODE_URL.",
	},
	PUBLIC_DEV_NODE_URL: {
		public: true,
		static: true,
		description:
			"The local dev node, asked only whether the wallet's nonce is stale when the app has no RPC of its own, and for the Solidity debugger's traces (dev only).",
	},
	PUBLIC_USE_BURNER_WALLET: {
		public: true,
		static: true,
		description: 'Set to offer the burner wallet (local and dev use).',
	},
	PUBLIC_WALLET_HOST: {
		public: true,
		static: true,
		description:
			'The hosted sign-in service URL: when set, email and social sign-in are offered beside wallets.',
	},
	PUBLIC_IMPERSONATE_ADDRESSES: {
		public: true,
		static: true,
		description:
			'Accounts the burner wallet may impersonate, comma-separated (dev only).',
	},
});
