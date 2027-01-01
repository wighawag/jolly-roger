import type {Component} from 'svelte';
import {chromeBar, type ChromeBar} from '#lib/core/ui/chrome.js';
import SendingBar from './in-flight/SendingBar.svelte';
import OfflineBanner from './offline/OfflineBanner.svelte';
import NonceCacheBanner from './nonce-cache/NonceCacheBanner.svelte';
import ChainResetBanner from './chain-reset/ChainResetBanner.svelte';
import RpcHealthBanner from './rpc-health/RpcHealthBanner.svelte';
import IndexStoppedBanner from './index-stopped/IndexStoppedBanner.svelte';

/**
 * THIS APP'S CHROME, top to bottom. The order of this array is the order on
 * screen.
 *
 * HERE RATHER THAN IN `core/`, unlike `layers.ts`, and the split is the point.
 * WHICH bars an app has is an app's own business: a descendant that drops the
 * nonce-cache bar or adds a "round closing in 20s" bar edits THIS file, which
 * the template touches rarely, instead of `routes/+layout.svelte`, which it
 * touches constantly. `core/ui/chrome.ts` holds only the shape, and
 * `core/ui/AppShell.svelte` holds the height contract, which is not an app's
 * business (see the note there on why the contract is deliberately not
 * replaceable).
 *
 * Adding one is one line. It renders in the flow, so the content region shrinks
 * by exactly its height and nothing goes under the fold.
 */
export const CHROME = [
	chromeBar(
		'sending',
		SendingBar,
		'A dispatch being awaited, when the app chose the in-flow placement. ' +
			'First because it is the most transient of them, so it reads as ' +
			'the newest thing to have happened.',
	),
	chromeBar(
		'offline',
		OfflineBanner,
		'The browser reports no network. Above the RPC bars because it explains ' +
			'them: an offline device has no working RPC either, and two bars ' +
			'saying so is one bar too many (RpcHealthBanner suppresses itself ' +
			'while this one is up).',
	),
	chromeBar(
		'chain-reset',
		ChainResetBanner,
		'A local dev chain was reset under the same id, and a wallet that ' +
			'caches nonces is connected: said before the first send, so it sits ' +
			'above the bar that explains a send already stuck.',
	),
	chromeBar(
		'nonce-cache',
		NonceCacheBanner,
		"The wallet's cached nonce is ahead of the chain, so what it sends " +
			'will not mine. A user action is needed, unlike the two around it.',
	),
	chromeBar(
		'index-stopped',
		IndexStoppedBanner,
		'The app reads an index of the chain, which stopped and was started ' +
			'again in vain (`#lib/indexer/stopped.js`). Above the RPC bar: that ' +
			'one ends by itself, and this one takes a reload.',
	),
	chromeBar(
		'rpc-health',
		RpcHealthBanner,
		'No RPC configured and no wallet connected, or the RPC is failing. ' +
			'Last because it is the condition a user can do least about.',
		{
			// The home page reads no onchain data, so an unhealthy RPC is not yet a
			// problem there. A route id rather than a pathname: it is base-path
			// independent, so this still works under IPFS and relative deploys.
			when: ({routeId}) => routeId !== '/',
		},
	),
] as const satisfies readonly ChromeBar[];

/**
 * WHAT ONE SURFACE GETS ABOVE ITS PAGE: a navbar and a list of bars.
 *
 * A **surface** is whatever owns the screen right now. Almost always that is
 * this app showing a page, and then the answer is `APP_CHROME` below and there
 * is nothing to declare. The case this type exists for is the other one: a page
 * that is not showing THIS app at all.
 *
 * THE TEST THAT DECIDES, AND IT IS NOT "EMBEDDED VERSUS FULL SCREEN". It is
 * whether the chrome's CLAIMS REMAIN TRUE of the surface the player is looking
 * at. The chrome says who you are connected as, what you hold and whether the
 * chain is answering. A page that embeds something else as ONE THING among
 * others - a demo panel, a preview, a world in a frame - leaves every one of
 * those claims true of the app around it, so it keeps the app's chrome and
 * declares nothing. A page a different world OWNS makes them false: the account
 * on screen is one that world generated, the connection is to something that is
 * not a network, and the player who met the online version first reads the
 * position on screen as "my account changed".
 *
 * A surface in the second case declares its own, and what it then shows follows
 * from the same test rather than from taste: a control whose only truthful value
 * here is "not applicable" is ABSENT, not disabled and not showing a
 * placeholder. See ADR-0009 (`work` branch), and ADR-0004 on
 * `template-commit-reveal`'s `work` branch for the case that produced it.
 *
 * WHERE A DECLARATION LIVES: on the route's own PAGE DATA, as `surfaceChrome`
 * (see `app.d.ts`), which is to say in a `+page.ts` beside the `+page.svelte`
 * that needs it. Three things follow, and all three are why it is not a
 * route-id table in this file or an `{#if}` in `+layout.svelte`.
 *
 * 1. The answer is in the directory of the surface it is about, so whoever edits
 *    the page has the declaration open.
 * 2. A repo that DELETES an inherited route deletes its declaration with it.
 *    A table keyed on route ids would keep an entry pointing at a page that no
 *    longer exists, and a per-route `if` would keep it in the most-edited file
 *    in this template.
 * 3. It is static and it prerenders, so the chrome does not depend on anything
 *    having mounted. A surface's navbar is up in the first paint, exactly as
 *    the app's is.
 *
 * TWO OBLIGATIONS ON A DECLARED NAVBAR, both load-bearing.
 *
 * **Its root must carry `data-app-navbar`.** A replacement navbar is still a
 * navbar: the shell reserves `var(--navbar-height)` for it whatever it is, and
 * `e2e/tests/layout-shell.e2e.ts` measures that attribute to hold the geometry
 * contract (the page sits BELOW the chrome, not under it). This template shipped
 * the other outcome once, and the casualty was a game's phase countdown. See the
 * `navbar` prop in `core/ui/AppShell.svelte`.
 *
 * **It is rendered by the LAYOUT, outside every route subtree.** That is not an
 * implementation detail, it is the constraint that shapes these components: a
 * page that provides its own context (svelte's `setContext` shadows for a
 * SUBTREE) is BELOW this, so a declared navbar cannot see it and must not try.
 * Take the facts from app-scoped modules instead - the same modules the page
 * itself starts the world with - which is what makes it possible to say what a
 * world is without being inside it. Like a bar, a declared navbar is therefore
 * zero-prop and self-gating: it renders what is true now and nothing when there
 * is nothing yet to say.
 */
export type SurfaceChrome = {
	/**
	 * The bar at the top, or `undefined` for the app's own. Absent is the answer
	 * for a surface that only wants a bar of its own.
	 *
	 * `null` is NO NAVBAR AT ALL: a surface that frames itself (a game whose
	 * own furniture at the edges holds the way out and the account), so any
	 * bar up there would be a second frame. It is floating by implication
	 * (`chromeFor` says so), since there is nothing to reserve a band for, and
	 * the obligation to carry `data-app-navbar` falls with the navbar: what
	 * stands in its slot is `data-app-no-navbar`, the handle that tells the
	 * shell's suites the absence was declared rather than lost. The surface
	 * then owns the way back home, which no chrome offers it any more. See
	 * {@link NO_CHROME}.
	 */
	readonly navbar?: Component | null;
	/** The condition bars, top to bottom. `[]` for none. */
	readonly bars: readonly ChromeBar[];
	/**
	 * THE CHROME FLOATS OVER THE PAGE instead of taking space above it.
	 *
	 * For a surface that is a full-bleed world with its own furniture at the
	 * edges (a game board with a countdown in one corner and a phase banner
	 * across the top): the navbar and the bars are drawn OVER it, and the page
	 * gets the whole viewport. Without this, such a surface draws its top edge
	 * one band lower than the screen's, and a game whose design puts its own
	 * boxes at the top of the screen shows two top bars.
	 *
	 * What does not change is that the chrome is on screen and on top: the
	 * navbar still carries `data-app-navbar`, the bars still stack under it in
	 * order, and nothing is hidden. What changes is who pays for the space: the
	 * surface, which has to leave its own top edge clear where the chrome sits.
	 * That is a real cost, and why it is opt-in: a page of text under a floating
	 * bar is a page whose first line is covered. See `core/ui/AppShell.svelte`.
	 */
	readonly floating?: boolean;
};

/**
 * WHAT A SURFACE GETS WHEN IT DECLARES NOTHING, which is every route in this app
 * and every route in every descendant until one says otherwise.
 *
 * No navbar of its own, meaning the app's, and this app's bars.
 */
export const APP_CHROME: SurfaceChrome = {bars: CHROME};

/**
 * NO CHROME AT ALL: no navbar, no bar, and the page gets the whole viewport.
 *
 * For a surface that is its own frame, such as a game screen whose corners
 * hold its menu, its account and its settings. The test is still the one
 * above, applied once more: every claim the chrome would make is one the
 * surface makes itself, in its own place, so the chrome would only say it
 * twice. What the surface takes on is everything the chrome used to give it:
 * the way back home, and any condition (no network, a failing RPC) worth
 * telling the player about.
 */
export const NO_CHROME: SurfaceChrome = {
	navbar: null,
	bars: [],
	floating: true,
};

/**
 * THE SELECTION, and the whole of it. `routes/+layout.svelte` renders what this
 * returns and decides nothing itself, so "which chrome is this" is one function
 * with a test on both of its directions rather than a condition in markup.
 *
 * Takes page data rather than reading it, because only `routes/**` and
 * `lib/kit` may ask the framework where it is (`lib/kit/README.md`).
 */
export function chromeFor(data: {
	readonly surfaceChrome?: SurfaceChrome;
}): SurfaceChrome {
	const declared = data.surfaceChrome ?? APP_CHROME;
	// NO NAVBAR IS FLOATING, whatever the declaration says: with nothing in the
	// slot, a band reserved for it would be a blank strip above the page.
	return declared.navbar === null && !declared.floating
		? {...declared, floating: true}
		: declared;
}
