/**
 * THE APP'S TRIGGERS, AS A TRIGGER SERVICE HOSTS THEM: a function of what the
 * indexer indexes (`source.json`, which build.mjs writes from the deployment),
 * so a service's config names the app's module and its source, and no contract
 * address of its own.
 *
 * build.mjs bundles it into `.generated/triggers.js`, a module that imports
 * nothing (the definitions import types only), so it runs beside the trigger
 * service's packages wherever they are installed: the dev stack's `serve.ts`
 * uses it, and so does a hosted trigger service serving this app among others
 * (README.push-notifications.md, the "In production" paragraph).
 */
import {greetingTriggers} from '#lib/onchain/notifier/greetings.js';

/** What the indexer indexes, as `source.json` says it: the first contract is GreetingsRegistry. */
export type IndexedSource = {
	chainId: string;
	contracts: readonly {address: string}[];
};

export function triggers(source: IndexedSource) {
	return greetingTriggers(source.contracts[0].address as `0x${string}`);
}
