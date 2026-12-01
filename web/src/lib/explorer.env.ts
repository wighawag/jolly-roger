import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The variable the explorer's transaction list reads
 * (`routes/explorer/components/TransactionList.svelte`), gathered by
 * `src/env.ts`.
 */
export const variables = defineEnvVars({
	PUBLIC_EXPLORER_BLOCK_INDEX_ENABLED: {
		public: true,
		static: true,
		description:
			"Set to true to list an address's transactions from the block index.",
	},
});
