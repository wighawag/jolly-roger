import {goto} from '$app/navigation';
import {page} from '$app/state';
import type {
	NavigationDriver,
	NavigationLocation,
	NavigationState,
} from '#lib/core/navigation/index.js';

/**
 * The SvelteKit half of the navigation seam (ADR-0004, `work` branch).
 *
 * THE ADAPTER LAYER: `#lib/kit` is the only place that may import `$app/*`.
 * Everything else in the app talks to `NavigationService`, which is why swapping
 * the framework is a matter of writing another driver rather than auditing the
 * whole tree. See `#lib/kit/README.md`.
 *
 * `goto(url, {shallow: true, state})` is SvelteKit's shallow routing (Kit 3's
 * form of the deprecated `pushState`, `replace: true` that of `replaceState`):
 * it creates or rewrites a history entry WITHOUT navigating, so an overlay
 * never re-runs `load`, and a shallow `goto(sameUrl, ...)` leaves the URL
 * byte-for-byte identical. Unlike `pushState`, it runs the navigation hooks,
 * which is why `attachesAfter` below exists.
 */
export type KitNavigationDriver = NavigationDriver & {
	/**
	 * Report a change the driver cannot see for itself.
	 *
	 * SvelteKit surfaces its own navigations (and its shallow-routing state)
	 * through `page`, which is only readable reactively inside a component, so
	 * the component that owns this driver pushes those in. The listeners in
	 * `start` cover the rest: the hash-based transitions that path-based IPFS
	 * gateways force on us (`core/utils/web/path.ts`), which are not always
	 * router events.
	 */
	notify(): void;
};

/**
 * SvelteKit's refusal of a URL that resolves to no route: its error code,
 * `navigation_route_missing`, is in the message in dev (`code\nmessage\nurl`)
 * and in production (the docs URL ending in the code), Kit 3.4.1's
 * `messages/client-errors.js`.
 */
function isRouteMissing(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return /navigation_route_missing/.test(message);
}

/** Where `shallowEntry` keeps an overlay's token in an entry it writes itself. */
const TOKEN_KEY = 'jolly-roger:overlayToken';

export function createKitNavigationDriver(): KitNavigationDriver {
	let notifyChanged: (() => void) | undefined;

	// THE ENTRY A PUSH OR REPLACE MAKES, until SvelteKit has made it.
	//
	// The service pushes and reads back in the same tick (`pushEphemeral`, then
	// `sync`), and 2.x's `pushState` wrote history synchronously. Kit 3's shallow
	// `goto` awaits the router before it writes anything, so reading the
	// browser there gave the entry we were leaving: an overlay judged out of the
	// URL, closed the moment it opened. So `read` answers with the entry asked
	// for until the `goto` settles, then the browser again (the same entry,
	// or the old one if the router refused it), and says so through `notify`.
	let pending: NavigationLocation | undefined;
	// And one at a time, in the order asked: a traversal queued behind a push
	// must not run before it, or it pops past the entry it meant to pop.
	let queue: Promise<unknown> = Promise.resolve();

	function enqueue(step: () => unknown, expected?: NavigationLocation) {
		if (expected) pending = expected;
		queue = queue
			.then(step)
			.catch((error) => {
				console.error('[navigation] shallow navigation failed', error);
			})
			.finally(() => {
				if (expected && pending === expected) pending = undefined;
				if (expected) notifyChanged?.();
			});
	}

	// A SHALLOW ENTRY THE ROUTER REFUSED, made with the History API instead.
	//
	// Kit 3 resolves the URL of a shallow `goto` to a route and REJECTS one that
	// matches none, which is every URL of the client-rendered error page (the
	// static host's 404 fallback): an overlay opened there pushed nothing and
	// closed at once. 2.x's `pushState` resolved nothing, so this is where Kit 3
	// would otherwise take overlays away from that page. The entry is written
	// directly, carrying SvelteKit's own state for the page (so its popstate
	// handling still reads the entries around it as the same page) plus the
	// overlay's token under a key of ours, which `read` looks at first.
	function shallowEntry(
		url: URL,
		state: NavigationState,
		options: {replace?: boolean},
	) {
		return goto(url, {
			shallow: true,
			...options,
			state: state as App.PageState,
		}).catch((error) => {
			// ONLY the router's refusal. Kit writes its own entry before it runs
			// the navigation hooks, so any later failure rejects after the entry
			// exists, and writing one here would push a second: rethrown, and
			// logged by `enqueue`.
			if (!isRouteMissing(error)) throw error;
			const entry: Record<string, unknown> = {
				...((history.state as Record<string, unknown> | null) ?? {}),
				[TOKEN_KEY]: state.overlayToken,
			};
			if (state.overlayToken === undefined) delete entry[TOKEN_KEY];
			if (options.replace) history.replaceState(entry, '', url);
			else history.pushState(entry, '', url);
			if (import.meta.env.DEV) {
				console.debug(
					'[navigation] shallow navigation refused by the router, written directly',
					error,
				);
			}
		});
	}

	function read(): NavigationLocation {
		if (pending) return {url: new URL(pending.url), token: pending.token};
		const own = (history.state as Record<string, unknown> | null)?.[TOKEN_KEY];
		if (typeof own === 'string') {
			return {url: new URL(window.location.href), token: own};
		}
		const state = page.state as NavigationState | undefined;
		return {
			// `window.location`, NOT `page.url`.
			//
			// Shallow routing changes the address bar without navigating: SvelteKit's
			// shallow `goto` calls `history.pushState` and assigns `page.state` (and
			// `page.shallow`), and deliberately leaves `page.url` on the route the
			// page is still showing (client.js, `update_state`). Reading `page.url`
			// therefore reported the URL
			// WITHOUT the param we had just added, so a content overlay was judged
			// absent from the URL and closed the instant it opened: the address bar
			// changed and no modal appeared.
			//
			// `window.location` is what the address bar shows, what a reload would
			// use, and what a hash-based IPFS transition updates, so it is the one
			// answer that is right in all three worlds. The token still comes from
			// `page.state`, which is where SvelteKit keeps it.
			url: new URL(window.location.href),
			token: state?.overlayToken,
		};
	}

	return {
		read,

		push(url, state) {
			enqueue(() => shallowEntry(url, state, {}), {
				url: new URL(url),
				token: state.overlayToken,
			});
		},

		replace(url, state) {
			enqueue(() => shallowEntry(url, state, {replace: true}), {
				url: new URL(url),
				token: state.overlayToken,
			});
		},

		go(delta) {
			enqueue(() => history.go(-delta));
		},

		start(notify) {
			notifyChanged = notify;
			const onLocationChanged = () => notify();
			window.addEventListener('popstate', onLocationChanged);
			window.addEventListener('hashchange', onLocationChanged);
			return () => {
				notifyChanged = undefined;
				window.removeEventListener('popstate', onLocationChanged);
				window.removeEventListener('hashchange', onLocationChanged);
			};
		},

		guardUnload(shouldBlock) {
			// `beforeunload`, NOT SvelteKit's `beforeNavigate`, and the difference is
			// the requirement rather than a preference. The guard must fire for a
			// reload, a tab close and leaving the origin, and for nothing else;
			// `beforeNavigate` also fires for in-app navigations (where it would have
			// to be filtered by `willUnload`), it is a component-lifecycle API that
			// cannot be called from a plain module, and SvelteKit implements its own
			// `willUnload` case on this same event. Using it directly is the smaller
			// surface AND the exact semantics.
			//
			// The browser decides whether to show anything: a tab the user has not
			// interacted with is allowed to close without a prompt, and no browser
			// shows our text any more. This is why ADR-0004 calls it a courtesy.
			const onBeforeUnload = (event: BeforeUnloadEvent) => {
				if (!shouldBlock()) return;
				event.preventDefault();
				// `true`, NOT `''`. The spec asks the user to confirm when the event's
				// canceled flag is set OR `returnValue` is not the empty string, so
				// assigning the empty string is the one legacy value that means DO NOT
				// PROMPT. Browsers that predate honouring `preventDefault()` here
				// (Chrome and Edge before 119) look only at `returnValue`, so this was
				// silently a no-op on them while working in a current Chromium, which
				// is exactly the sort of difference a headless test does not show you.
				event.returnValue = true;
			};
			window.addEventListener('beforeunload', onBeforeUnload);
			return () => window.removeEventListener('beforeunload', onBeforeUnload);
		},

		notify() {
			notifyChanged?.();
		},
	};
}

/**
 * Whether an `afterNavigate` should attach the driver: after a real navigation
 * (the initial `enter` among them), never after a shallow one. Kit 3's shallow
 * `goto` runs the navigation hooks, which 2.x's `pushState` did not, and only
 * an attached driver makes shallow navigations, so a shallow one has nothing
 * to attach; `KitNavigation.svelte` says so rather than relying on that.
 */
export function attachesAfter(navigation: {shallow: boolean}): boolean {
	return !navigation.shallow;
}
