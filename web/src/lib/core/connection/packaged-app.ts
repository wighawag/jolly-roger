import {systemBrowser} from '@pagurus/client';
import type {SystemBrowser} from '@etherplay/connect';

/** What a hosted sign-in needs on top when the page runs in a packaged app. */
export type PackagedSignIn = {
	systemBrowser?: SystemBrowser;
	signingOrigin?: string;
};

/**
 * The page in a native app (`pnpm app`, pagurus) rather than on its website.
 *
 * A WebView has no usable popup, so the sign-in opens in the user's own browser
 * (`systemBrowser`). And the page's origin is the app's own there
 * (`http://127.0.0.1:<port>`), so it asks for the accounts of the WEBSITE:
 * otherwise the same player would be somebody else in the app.
 *
 * Empty on a website, where nothing changes. A `website` that is not a public
 * https one, or is a placeholder, has no accounts to ask for: the app then has
 * its own, and the console says so.
 *
 * @param website the site's canonical URL
 * @param browser the shell's, a parameter for the tests
 */
export function packagedSignIn(
	website: string | undefined,
	browser: SystemBrowser | undefined = shellBrowser(),
): PackagedSignIn {
	if (!browser) {
		return {};
	}
	const signingOrigin = publicOrigin(website);
	if (!signingOrigin) {
		console.error(
			`This app was packaged without the address of its website, so its accounts are its own: ` +
				`set "canonicalURL" in src/web-config.json (it is ${JSON.stringify(website)}).`,
		);
	}
	return {systemBrowser: browser, ...(signingOrigin ? {signingOrigin} : {})};
}

/**
 * The shell's browser, on the shell's own origin only. The client reads the
 * shell from the page's address, which on a website is whatever a link says.
 */
function shellBrowser(): SystemBrowser | undefined {
	if (
		typeof location === 'undefined' ||
		location.protocol !== 'http:' ||
		location.hostname !== '127.0.0.1'
	) {
		return undefined;
	}
	return systemBrowser();
}

/** Placeholders: no game is served there, and an account asked for there would be a stranger's. */
const NOBODYS = /^localhost$|(^|\.)example\.(com|net|org)$/;

function publicOrigin(website: string | undefined): string | undefined {
	try {
		// not `URL.parse`: an app runs in the device's WebView, which may be old
		const url = new URL(website ?? '');
		return url.protocol === 'https:' && !NOBODYS.test(url.hostname)
			? url.origin
			: undefined;
	} catch {
		return undefined;
	}
}
