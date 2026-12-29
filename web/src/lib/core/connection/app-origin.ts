import {packagedSignIn} from './packaged-app';

/**
 * WHO THIS APP IS TO THE SERVICES BESIDE IT (push, triggers, messages), which keep
 * everything under the app's origin and check it against the one the account's keys were
 * made for. Every service is given this one, never `location.origin`
 * (`test/lib/core/connection/app-origin.test.ts` looks for one that is).
 *
 * - On a website, the page's origin.
 * - In a packaged app (`./packaged-app`), the website's: the page's own is
 *   `http://127.0.0.1:<port>` there, while the player signs in as on the website. So the
 *   player finds the same chat room and the same messages in both.
 * - In a packaged app that was given no website (`missing: 'website'`), the page's own,
 *   which is what its accounts are for. It is nobody's address, so a service that brings
 *   people together has nothing to offer there, and says so.
 *
 * For a service to know the app by. An address to hand to somebody else is
 * `./page-address`, and one that leads back to this very page (a sign-in's) is the page's.
 */
export type AppOrigin = {
	/** undefined where there is no page (a server render) */
	origin: string | undefined;
	packaged: boolean;
	missing?: 'website';
};

/**
 * @param website the site's canonical URL
 * @param page the page's origin, a parameter for the tests, as `signIn` is
 */
export function appOrigin(
	website: string | undefined,
	page: string | undefined = typeof location !== 'undefined'
		? location.origin
		: undefined,
	signIn = packagedSignIn(website),
): AppOrigin {
	if (!signIn.systemBrowser) return {origin: page, packaged: false};
	return signIn.signingOrigin
		? {origin: signIn.signingOrigin, packaged: true}
		: {origin: page, packaged: true, missing: 'website'};
}
