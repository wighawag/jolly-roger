import deployGreetingsRegistry from 'jolly-roger-contracts/deploy/001_deploy_greetings_registry.js';

/**
 * WHAT AN EMBEDDED WORLD MUST DEPLOY for the app's context to work, and the
 * rocketh setup it deploys with, in ONE place, reached through
 * `#app-specific/test-world` (web/package.json) by every suite that boots a
 * world (`test/test-world-boundary.test.ts` holds that). A descendant that
 * replaces the app's contracts (its own contracts package, its own deploy
 * scripts) writes a module of its own with these three exports and points the
 * alias at it, so it edits no stem file. Its e2e twin is `MAIN_PAGE` of
 * `#app-specific/e2e`, whose `contract` names the same contract.
 */
export {config, extensions} from 'jolly-roger-contracts/rocketh/config.js';

/** The deploy scripts a world runs, in order. */
export const APP_SCRIPTS = [
	{id: '001_deploy_greetings_registry', module: deployGreetingsRegistry},
];

/** The deployment name of the contract the app's context reads. */
export const APP_CONTRACT = 'GreetingsRegistry' as const;
