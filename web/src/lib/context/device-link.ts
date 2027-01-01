import type {Component} from 'svelte';
import type {Readable} from 'svelte/store';
import type {DeviceLinkWords} from '#lib/ui/device-link/words.js';
import type {CoreServices} from './core.js';
import * as app from '#app-specific';

/** What an app may say of "continue on another device"; the rest is the framework's. */
export type DeviceLinkDeclaration = {
	/** Its own words, for any of them. */
	readonly words?: Partial<DeviceLinkWords>;
	/**
	 * `false`: no line in the account menu, the app opens the window from a place
	 * of its own (`context.overlays.use(deviceLinkPrompt).open()`).
	 */
	readonly menu?: boolean;
	/** What the app adds at the end of the window: a component with no props. */
	readonly adds?: Component;
	/** What else the private link opens, beside this page: `?match=7`. */
	readonly query?: () => string;
	/** An action of the app's under way, which switching player would cut. */
	readonly busy?: Readable<boolean>;
	/**
	 * Sends what this browser still has to share, before it is another player's.
	 * Waited for a few seconds at most.
	 */
	readonly beforeSwitch?: (core: CoreServices) => Promise<unknown>;
	/** Where the other players are kept in the browser's storage. */
	readonly storageKey?: string;
};

/**
 * CONTINUING ON ANOTHER DEVICE, as the app declares it: an optional
 * `DEVICE_LINK` of its `#app-specific` module, best written
 * `satisfies DeviceLinkDeclaration`, and `false` for an app that offers none of
 * it. Read as `./toasts.ts` reads `TOASTS`, and for the reasons it gives.
 *
 * It is there only where players are given an account (`PUBLIC_AUTO_ACCOUNT`), or
 * may be guests: that account is what a private link carries.
 */
export function deviceLinkDeclaration(): DeviceLinkDeclaration | undefined {
	const declared =
		'DEVICE_LINK' in app
			? (app as unknown as {DEVICE_LINK?: DeviceLinkDeclaration | false})
					.DEVICE_LINK
			: undefined;
	return declared === false ? undefined : (declared ?? {});
}
