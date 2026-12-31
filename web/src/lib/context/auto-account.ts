import type {AutoAccountOptions} from '#lib/core/auto-account/index.js';
import type {CoreServices} from './core.js';
import * as app from '#app-specific';

/** What an app may say of the automatic account (`PUBLIC_AUTO_ACCOUNT`). */
export type AutoAccountDeclaration = AutoAccountOptions & {
	/**
	 * What else a player needs before their first transaction, once they have an
	 * account and gas: minting a test token to stake, say. Run once per page
	 * load, so it looks at the chain first and does nothing when it is done. It
	 * sends with what it is given and never with the app's own context, whose
	 * `ensureConnected()` waits for this to end. What
	 * it throws stops the action; an `AutoAccountError` is shown as it is.
	 */
	readonly setup?: (core: CoreServices) => Promise<void>;
};

/**
 * THE AUTOMATIC ACCOUNT, as the app declares it: an optional `AUTO_ACCOUNT` of
 * its `#app-specific` module, best written `satisfies AutoAccountDeclaration`.
 * Read as `./toasts.ts` reads `TOASTS`, and for the reasons it gives.
 */
export function autoAccountDeclaration(): AutoAccountDeclaration {
	return (
		('AUTO_ACCOUNT' in app
			? (app as unknown as {AUTO_ACCOUNT?: AutoAccountDeclaration}).AUTO_ACCOUNT
			: undefined) ?? {}
	);
}
