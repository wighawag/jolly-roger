// WHAT THE NOTIFIER FOLLOWS, named once: the app's one module of the
// notifier besides its trigger definitions (`triggers.ts`). build.mjs bundles
// the processor and reads the contract's deployment from it, serve.ts names the
// indexer and the trigger service's app after it, and scripts/run-e2e-tests.sh
// gives the app PUBLIC_NOTIFIER under that name. An app whose subject is not
// the greetings (a game indexing its own contract) changes this file, and no
// other file of the notifier; the app's PUBLIC_NOTIFIER follows `app` too, in
// web/.env.localhost for the dev stack and in a deployment's own env.
export const subject = {
	// the indexer's name and the trigger service's app: its registration API is
	// at `/<app>/...`, which PUBLIC_NOTIFIER names (web/.env.localhost)
	app: 'greetings',
	// the deployment record the indexer follows (contracts/deployments/<name>/)
	contract: 'GreetingsRegistry',
	// the processor's bundle entry, from web/: one self-contained file
	// exporting `createProcessor`, for `etherfold run -p`
	processor: 'src/lib/onchain/indexer/processor.bundle.ts',
};
