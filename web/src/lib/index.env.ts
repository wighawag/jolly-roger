import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The variables this app's composition reads (`./index.ts`): the block
 * explorer and the faucet, gathered by `src/env.ts`.
 */
export const variables = defineEnvVars({
	PUBLIC_USE_INTERNAL_EXPLORER: {
		public: true,
		static: true,
		description:
			"Set to true to link transactions and addresses to the app's own explorer.",
	},
	PUBLIC_FAUCET_API: {
		public: true,
		static: true,
		description:
			"The faucet's API URL; empty means no faucet request from the app.",
	},
	PUBLIC_FAUCET_LINK: {
		public: true,
		static: true,
		description: 'A link to a faucet page; empty means none.',
	},
});
