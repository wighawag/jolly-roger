import {defineEnvVars} from '@sveltejs/kit/env';

/** Whether players are given an account (`#lib/core/auto-account`). */
export const variables = defineEnvVars({
	PUBLIC_AUTO_ACCOUNT: {
		public: true,
		static: true,
		description:
			'The id of the chain (or `dev`, any local dev chain) whose players are given an account kept by their browser, with gas from PUBLIC_FAUCET_API and nothing asked. Only for a chain whose money is worth nothing: the app refuses to start when it is not the chain it is built for.',
	},
});
