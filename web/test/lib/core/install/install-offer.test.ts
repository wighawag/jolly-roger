import {describe, it, expect, vi} from 'vitest';
import {get} from 'svelte/store';
import {
	createInstallOffer,
	detectPlatform,
	pushNeedsHomeScreen,
	type InstallWindow,
} from '../../../../src/lib/core/install/index.js';

/**
 * The menu's offer to install the app (demo-fixes DF9, the human's idea).
 *
 * A Chromium browser that finds the app installable fires
 * `beforeinstallprompt`, which the offer keeps so the menu's "Install the app"
 * can show the browser's own prompt later. iPhone and iPad have no such event:
 * a page is installed from Share, Add to Home Screen, and since iOS 16.4 that
 * is also the only way a web app receives push, so the offer there is the
 * steps. An app already running installed offers nothing. Each offer can be
 * turned off by the app (the human: "developer should be able to disable them
 * or adjust their settings").
 */

const UA = {
	iphone:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
	ipadDesktop:
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15',
	mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15',
	android:
		'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
};

type Listener = (event: Event) => void;

function fakeWindow(
	options: {
		userAgent?: string;
		maxTouchPoints?: number;
		standalone?: boolean;
		displayMode?: 'browser' | 'standalone' | 'fullscreen' | 'minimal-ui';
	} = {},
) {
	const listeners = new Map<string, Listener[]>();
	const target: InstallWindow = {
		navigator: {
			userAgent: options.userAgent ?? UA.android,
			maxTouchPoints: options.maxTouchPoints ?? 0,
			standalone: options.standalone,
		},
		matchMedia: (query: string) =>
			({
				matches: query.includes(
					`(display-mode: ${options.displayMode ?? 'browser'})`,
				),
			}) as MediaQueryList,
		addEventListener: ((type: string, listener: Listener) => {
			listeners.set(type, [...(listeners.get(type) ?? []), listener]);
		}) as InstallWindow['addEventListener'],
	};
	function fire(type: string, event: Event = new Event(type)) {
		for (const listener of listeners.get(type) ?? []) listener(event);
		return event;
	}
	return {target, fire};
}

function promptEvent(outcome: 'accepted' | 'dismissed' = 'accepted') {
	const event = new Event('beforeinstallprompt', {cancelable: true});
	const prompt = vi.fn(async () => {});
	Object.assign(event, {
		prompt,
		userChoice: Promise.resolve({outcome, platform: 'web'}),
	});
	return {event, prompt};
}

describe('detectPlatform', () => {
	it('knows an iPhone, and an iPad asking for the desktop site', () => {
		expect(detectPlatform(fakeWindow({userAgent: UA.iphone}).target)).toEqual({
			ios: true,
			installed: false,
		});
		expect(
			detectPlatform(
				fakeWindow({userAgent: UA.ipadDesktop, maxTouchPoints: 5}).target,
			).ios,
		).toBe(true);
		expect(detectPlatform(fakeWindow({userAgent: UA.mac}).target).ios).toBe(
			false,
		);
		expect(detectPlatform(fakeWindow({userAgent: UA.android}).target).ios).toBe(
			false,
		);
	});

	it('knows an app running installed, in every display the manifest may ask', () => {
		for (const displayMode of [
			'standalone',
			'fullscreen',
			'minimal-ui',
		] as const) {
			expect(detectPlatform(fakeWindow({displayMode}).target).installed).toBe(
				true,
			);
		}
		expect(
			detectPlatform(
				fakeWindow({userAgent: UA.iphone, standalone: true}).target,
			).installed,
		).toBe(true);
		expect(detectPlatform(fakeWindow().target).installed).toBe(false);
	});

	it('is nothing off the browser, or in a partial window', () => {
		expect(detectPlatform(undefined)).toEqual({ios: false, installed: false});
		// as a test stands one up: an EventTarget for the context's listeners
		const partial = new EventTarget() as unknown as InstallWindow;
		expect(detectPlatform(partial)).toEqual({ios: false, installed: false});
		expect(get(createInstallOffer(partial))).toEqual({kind: 'none'});
	});
});

describe('pushNeedsHomeScreen', () => {
	it('is true for an iPhone or iPad tab only', () => {
		expect(pushNeedsHomeScreen(fakeWindow({userAgent: UA.iphone}).target)).toBe(
			true,
		);
		expect(
			pushNeedsHomeScreen(
				fakeWindow({userAgent: UA.iphone, standalone: true}).target,
			),
		).toBe(false);
		expect(
			pushNeedsHomeScreen(fakeWindow({userAgent: UA.android}).target),
		).toBe(false);
		expect(pushNeedsHomeScreen(undefined)).toBe(false);
	});
});

describe('createInstallOffer', () => {
	it('offers nothing until the browser says the app is installable', () => {
		const {target} = fakeWindow();
		expect(get(createInstallOffer(target))).toEqual({kind: 'none'});
	});

	it("keeps the browser's prompt and shows it on install()", async () => {
		const {target, fire} = fakeWindow();
		const offer = createInstallOffer(target);
		const {event, prompt} = promptEvent('accepted');
		fire('beforeinstallprompt', event);
		// kept for later: the browser's own mini bar is not shown
		expect(event.defaultPrevented).toBe(true);
		expect(get(offer)).toEqual({kind: 'prompt'});

		await expect(offer.install()).resolves.toBe('accepted');
		expect(prompt).toHaveBeenCalledTimes(1);
		// a prompt is good once: accepted, the offer goes
		expect(get(offer)).toEqual({kind: 'none'});
		await expect(offer.install()).resolves.toBe('unavailable');
		expect(prompt).toHaveBeenCalledTimes(1);
	});

	it("goes when the app gets installed by the browser's own menu", () => {
		const {target, fire} = fakeWindow();
		const offer = createInstallOffer(target);
		fire('beforeinstallprompt', promptEvent().event);
		fire('appinstalled');
		expect(get(offer)).toEqual({kind: 'none'});
	});

	it('waits for the next prompt after a dismissed one', async () => {
		const {target, fire} = fakeWindow();
		const offer = createInstallOffer(target);
		fire('beforeinstallprompt', promptEvent('dismissed').event);
		await expect(offer.install()).resolves.toBe('dismissed');
		expect(get(offer)).toEqual({kind: 'none'});
		fire('beforeinstallprompt', promptEvent().event);
		expect(get(offer)).toEqual({kind: 'prompt'});
	});

	it('tells a live subscriber, and a later one, what changed', () => {
		const {target, fire} = fakeWindow();
		const offer = createInstallOffer(target);
		const seen: string[] = [];
		const stop = offer.subscribe((state) => seen.push(state.kind));
		fire('beforeinstallprompt', promptEvent().event);
		expect(seen).toEqual(['none', 'prompt']);
		stop();
		// installed while nobody listened: a later subscriber starts from it
		fire('appinstalled');
		const later: string[] = [];
		offer.subscribe((state) => later.push(state.kind))();
		expect(later).toEqual(['none']);
		expect(seen).toEqual(['none', 'prompt']);
	});

	it('offers the Home Screen steps on an iPhone tab, nothing installed', () => {
		expect(
			get(createInstallOffer(fakeWindow({userAgent: UA.iphone}).target)),
		).toEqual({kind: 'home-screen'});
		expect(
			get(
				createInstallOffer(
					fakeWindow({userAgent: UA.iphone, standalone: true}).target,
				),
			),
		).toEqual({kind: 'none'});
	});

	it('offers nothing in an app already running installed', () => {
		const {target, fire} = fakeWindow({displayMode: 'fullscreen'});
		const offer = createInstallOffer(target);
		fire('beforeinstallprompt', promptEvent().event);
		expect(get(offer)).toEqual({kind: 'none'});
	});

	it('leaves the browser alone when the app turns the prompt off', () => {
		const {target, fire} = fakeWindow();
		const offer = createInstallOffer(target, {browserPrompt: false});
		const {event} = promptEvent();
		fire('beforeinstallprompt', event);
		// not kept: the browser shows whatever it shows by itself
		expect(event.defaultPrevented).toBe(false);
		expect(get(offer)).toEqual({kind: 'none'});
	});

	it('offers no steps when the app turns them off', () => {
		const offer = createInstallOffer(
			fakeWindow({userAgent: UA.iphone}).target,
			{
				homeScreenSteps: false,
			},
		);
		expect(get(offer)).toEqual({kind: 'none'});
	});

	it('is nothing off the browser', async () => {
		const offer = createInstallOffer(undefined);
		expect(get(offer)).toEqual({kind: 'none'});
		await expect(offer.install()).resolves.toBe('unavailable');
	});
});
