import type {ClientInit} from '@sveltejs/kit/hooks';
import {PUBLIC_AUTO_ACCOUNT} from '#lib/kit/env.js';
import {privateLinks} from '#lib/private-links.js';
import {pushHandoffs} from '#lib/push-handoffs.js';

/**
 * Runs once when the app starts in the browser, before SvelteKit's router
 * reads the URL and before the root layout (and `#lib`) loads: the moment a
 * push's hand-off (`#push-handoff=...`, QA F23) must be read and removed, so
 * neither the router nor the app's hash parameters ever see it, and its
 * `popstate`/`hashchange` listeners go before the router's. The same for a
 * player's private link (`#private=...`), a key, where the app gives its players
 * an account or may have guests. Imports nothing else of the app, which would evaluate it first.
 */
export const init: ClientInit = () => {
	pushHandoffs.install(window);
	if (PUBLIC_AUTO_ACCOUNT?.trim()) privateLinks.install(window);
};
