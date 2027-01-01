import type {AutoAccountOptions} from '#lib/core/auto-account/index.js';
import type {CoreServices} from './core.js';
import * as app from '#app-specific';

/** What an app may say of the automatic account (`PUBLIC_AUTO_ACCOUNT`). */
export type AutoAccountDeclaration = AutoAccountOptions & {
	/**
	 * Its players sign in themselves, with an account of their own, and are given
	 * none: only the gas and what else is needed to send. Without it they are
	 * given an account. It turns nothing on: `PUBLIC_AUTO_ACCOUNT` does.
	 */
	readonly playersSignIn?: boolean;
	/**
	 * With `playersSignIn`: the sign-in choice also offers to play as a guest, with
	 * an account this browser makes and keeps. `true` for everywhere, or a function
	 * of the page's address, asked each time the choice opens, for an app that has
	 * a place where an account lost with the browser's data will not do. Like the
	 * rest, nothing without `PUBLIC_AUTO_ACCOUNT`.
	 *
	 * It is about the offer alone: a guest who walks there is still connected, and
	 * `autoAccount.isGuest` is for the app to tell them to sign in.
	 */
	readonly guests?: boolean | ((page: URL) => boolean);
	/**
	 * What else a player needs before their first transaction, once they have an
	 * account and gas: minting a test token to stake, say. Run once per page load
	 * and account, and again once gas the faucet had refused has come, so it looks
	 * at the chain first and does nothing when it is done. It sends with what it is
	 * given and never with the app's own context, whose `ensureConnected()` waits
	 * for this to end.
	 *
	 * What it throws stops the action; an `AutoAccountError` is shown as it is. A
	 * player with an account of their own goes on when the faucet refuses, so this
	 * may run for them with no gas, and should not throw for that.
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
