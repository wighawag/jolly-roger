/**
 * THE OFFER TO INSTALL THE APP, as the menu shows it (demo-fixes DF9).
 *
 * Two browsers, two ways:
 *
 * - a Chromium browser (Android, desktop) that finds the app installable fires
 *   `beforeinstallprompt`. Kept here (its default prevented, so the browser's
 *   own mini bar does not show) until the user asks, then `install()` shows the
 *   browser's prompt. A prompt is good once, so the offer then goes until the
 *   browser fires another; `appinstalled` (an install from the browser's own
 *   menu) ends it too.
 * - iPhone and iPad have no such event: a page is installed from Share, Add
 *   to Home Screen. Since iOS 16.4 that is also the only way a web app receives
 *   push (an iOS tab has no `PushManager`), so the offer is the steps, and
 *   `pushNeedsHomeScreen` says when a push line should give them too.
 *
 * An app running installed (display mode standalone, fullscreen or
 * minimal-ui, or iOS's `navigator.standalone`) is offered nothing, and so is
 * any other browser (Firefox, desktop Safari), whose menus differ by version.
 *
 * PROCESS-SCOPED, created in `lib/index.ts` at module scope: the browser may
 * fire `beforeinstallprompt` once, early, before any app context exists, and a
 * listener added later never sees it.
 *
 * CONFIGURABLE by the app: each offer can be turned off (`InstallOfferOptions`).
 * With the browser prompt off, the event is left alone, so the browser shows
 * whatever it shows by itself.
 */
import {readable, type Readable} from 'svelte/store';

export type InstallOfferOptions = {
	/** offer Chromium's install prompt as "Install the app" (default true) */
	browserPrompt?: boolean;
	/** offer the Add to Home Screen steps on iPhone and iPad (default true) */
	homeScreenSteps?: boolean;
};

export type InstallOfferState =
	/** nothing to offer: installed, not installable (yet), or turned off */
	| {kind: 'none'}
	/** the browser's prompt is at hand: `install()` shows it */
	| {kind: 'prompt'}
	/** iPhone or iPad, not installed: the Add to Home Screen steps */
	| {kind: 'home-screen'};

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

export type InstallOffer = Readable<InstallOfferState> & {
	/** Shows the browser's install prompt, if one is at hand. Never rejects. */
	install(): Promise<InstallOutcome>;
};

/** What of the browser window this reads: a parameter, so a test hands a fake. */
export type InstallWindow = {
	navigator: {
		userAgent: string;
		maxTouchPoints?: number;
		/** iOS Safari's own flag for a page opened from the Home Screen */
		standalone?: boolean;
	};
	matchMedia(query: string): Pick<MediaQueryList, 'matches'>;
	addEventListener(type: string, listener: (event: Event) => void): void;
};

export type Platform = {
	/** an iPhone or iPad, whichever browser (all of them are WebKit there) */
	ios: boolean;
	/** this page is the installed app */
	installed: boolean;
};

/** The event Chromium fires; not in the DOM's types. */
type BeforeInstallPromptEvent = Event & {
	prompt(): Promise<void>;
	userChoice: Promise<{outcome: 'accepted' | 'dismissed'}>;
};

const INSTALLED_DISPLAYS = ['standalone', 'fullscreen', 'minimal-ui'];

export function detectPlatform(target: InstallWindow | undefined): Platform {
	// a partial window (a test's stub, an odd embedding) offers nothing
	if (!target?.navigator || typeof target.matchMedia !== 'function') {
		return {ios: false, installed: false};
	}
	const {userAgent = '', maxTouchPoints, standalone} = target.navigator;
	// iPadOS asks for the desktop site by default, as a Mac that has a touch screen
	const ios =
		/iPhone|iPad|iPod/.test(userAgent) ||
		(/Macintosh/.test(userAgent) && (maxTouchPoints ?? 0) > 1);
	const installed =
		standalone === true ||
		INSTALLED_DISPLAYS.some(
			(display) => target.matchMedia(`(display-mode: ${display})`).matches,
		);
	return {ios, installed};
}

/**
 * Whether this browser can get push only from the app added to the Home
 * Screen: an iPhone or iPad tab.
 */
export function pushNeedsHomeScreen(
	target: InstallWindow | undefined,
): boolean {
	const platform = detectPlatform(target);
	return platform.ios && !platform.installed;
}

export function createInstallOffer(
	target: InstallWindow | undefined,
	options: InstallOfferOptions = {},
): InstallOffer {
	const browserPrompt = options.browserPrompt ?? true;
	const homeScreenSteps = options.homeScreenSteps ?? true;
	const platform = detectPlatform(target);

	const none: InstallOfferState = {kind: 'none'};
	if (
		!target ||
		typeof target.addEventListener !== 'function' ||
		platform.installed
	) {
		return {
			subscribe: readable(none).subscribe,
			install: async () => 'unavailable',
		};
	}
	if (platform.ios) {
		const state: InstallOfferState = homeScreenSteps
			? {kind: 'home-screen'}
			: none;
		return {
			subscribe: readable(state).subscribe,
			install: async () => 'unavailable',
		};
	}

	let deferred: BeforeInstallPromptEvent | undefined;
	let set: ((state: InstallOfferState) => void) | undefined;
	const publish = () => set?.(deferred ? {kind: 'prompt'} : none);

	// Listening from creation, not from the first subscriber: the event may come
	// before anything renders the menu.
	if (browserPrompt) {
		target.addEventListener('beforeinstallprompt', (event) => {
			event.preventDefault();
			deferred = event as BeforeInstallPromptEvent;
			publish();
		});
		target.addEventListener('appinstalled', () => {
			deferred = undefined;
			publish();
		});
	}

	const store = readable<InstallOfferState>(none, (setter) => {
		set = setter;
		publish();
		return () => {
			set = undefined;
		};
	});

	async function install(): Promise<InstallOutcome> {
		const event = deferred;
		if (!event) return 'unavailable';
		// a prompt is good once, whatever the answer
		deferred = undefined;
		publish();
		try {
			await event.prompt();
			const choice = await event.userChoice;
			return choice.outcome;
		} catch {
			return 'unavailable';
		}
	}

	return {subscribe: store.subscribe, install};
}
