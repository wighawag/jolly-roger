import {appOrigin} from './app-origin';

/** An address of this page for somebody else, or what is missing to have one. */
export type PageAddress =
	{href: string; missing?: undefined} | {href?: undefined; missing: 'website'};

/** What the app's shell adds to its first page (`pagurus`, `pagurus_token`, ...): its own, a secret among it. */
const SHELLS_OWN = /^pagurus(_|=|$)/;

/**
 * THE ADDRESS OF THIS PAGE TO HAND OUT: an invite, a link to copy, the page to open in a
 * wallet's browser. On a website it is the page's own, untouched. A packaged app is at
 * `http://127.0.0.1:<port>`, which opens on no other device and in no other app, so there
 * it is the same page of the website, or nothing when the app was given no website: a
 * view then says so (`NO_WEBSITE`) rather than hand out a dead link.
 *
 * A page that exists on this device only (an offline world) has no address for anybody
 * else on the website either, and this changes nothing about it.
 *
 * @param website the site's canonical URL
 * @param href the page's address
 * @param app who the app is, a parameter for the tests
 */
export function pageAddress(
	website: string | undefined,
	href: string = location.href,
	app = appOrigin(website, new URL(href).origin),
): PageAddress {
	if (!app.packaged) return {href};
	if (app.missing || !app.origin) return {missing: 'website'};
	const {pathname, search, hash} = new URL(href);
	// as text: what is left of the query stays as it was written
	const query = search
		.slice(1)
		.split('&')
		.filter((part) => part && !SHELLS_OWN.test(part))
		.join('&');
	return {href: `${app.origin}${pathname}${query && `?${query}`}${hash}`};
}

/** What a view says in place of the address when it is missing. */
export const NO_WEBSITE =
	'This app was packaged without the address of its website, so it has no link to give: its maker sets "canonicalURL" in web-config.json.';
