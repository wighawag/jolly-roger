import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

/**
 * The SvelteKit driver's shallow routing, on Kit 3's API (K5-10): an overlay's
 * history entry is `goto(url, {shallow: true, state})`, a rewrite of the
 * current one adds `replace: true`. `pushState` and `replaceState` are
 * deprecated in Kit 3 and removed in the next major.
 *
 * And since a shallow `goto` now runs the navigation hooks (2.x's `pushState`
 * did not), the driver says which `afterNavigate` attaches it: a real
 * navigation, never a shallow one.
 */
const goto = vi.fn<(url: string | URL, opts?: object) => Promise<void>>();
vi.mock('$app/navigation', () => ({
	goto: (url: string | URL, opts?: object) => goto(url, opts),
	pushState: () => {
		throw new Error('pushState is deprecated: use goto(url, {shallow: true})');
	},
	replaceState: () => {
		throw new Error(
			'replaceState is deprecated: use goto(url, {shallow: true})',
		);
	},
}));
const page = {
	state: {} as {overlayToken?: string},
	url: new URL('https://a.b/'),
};
vi.mock('$app/state', () => ({page}));

const {createKitNavigationDriver, attachesAfter} =
	await import('../../../src/lib/kit/navigation-driver.ts');

beforeEach(() => {
	goto.mockReset();
	goto.mockResolvedValue();
	page.state = {};
	vi.stubGlobal('window', {
		location: {href: 'https://a.b/'},
		addEventListener: () => {},
		removeEventListener: () => {},
	});
	vi.stubGlobal('history', {go: vi.fn()});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** A goto that lands when told to, as Kit 3's does: after awaiting the router. */
function deferredGoto() {
	const landings: Array<() => void> = [];
	goto.mockImplementation(
		(url, opts) =>
			new Promise<void>((resolve) => {
				landings.push(() => {
					(window as any).location.href = String(url);
					page.state = (opts as {state?: {overlayToken?: string}})?.state ?? {};
					resolve();
				});
			}),
	);
	return () => landings.shift()?.();
}

describe('the SvelteKit navigation driver', () => {
	it('pushes an entry by a shallow goto, with its state', async () => {
		const state = {overlayToken: 't1'};
		createKitNavigationDriver().push(new URL('https://a.b/?op=1'), state);
		await vi.waitFor(() =>
			expect(goto).toHaveBeenCalledWith(new URL('https://a.b/?op=1'), {
				shallow: true,
				state,
			}),
		);
	});

	it('replaces the entry by a shallow goto with replace', async () => {
		const state = {overlayToken: 't2'};
		createKitNavigationDriver().replace(new URL('https://a.b/'), state);
		await vi.waitFor(() =>
			expect(goto).toHaveBeenCalledWith(new URL('https://a.b/'), {
				shallow: true,
				replace: true,
				state,
			}),
		);
	});

	it('reads a push at once, though Kit 3 applies it later', async () => {
		// The service pushes and reads back in the same tick (pushEphemeral then
		// sync): 2.x's pushState changed history synchronously, Kit 3's shallow
		// goto awaits the router first. Read the old entry there and an overlay
		// is judged out of the URL and closes as it opens.
		const land = deferredGoto();
		const driver = createKitNavigationDriver();
		const notify = vi.fn();
		driver.start(notify);
		driver.push(new URL('https://a.b/?op=1'), {overlayToken: 't1'});
		expect(driver.read().url.href).toBe('https://a.b/?op=1');
		expect(driver.read().token).toBe('t1');
		await vi.waitFor(() => expect(goto).toHaveBeenCalled());
		land();
		await vi.waitFor(() => expect(notify).toHaveBeenCalled());
		expect(driver.read().url.href).toBe('https://a.b/?op=1');
		expect(driver.read().token).toBe('t1');
	});

	it('applies pushes, replaces and a traversal in the order made', async () => {
		const land = deferredGoto();
		const driver = createKitNavigationDriver();
		driver.start(() => {});
		driver.push(new URL('https://a.b/?op=1'), {overlayToken: 't1'});
		driver.go(1);
		// The traversal waits for the push it would otherwise pop past.
		await vi.waitFor(() => expect(goto).toHaveBeenCalled());
		expect(history.go).not.toHaveBeenCalled();
		land();
		await vi.waitFor(() => expect(history.go).toHaveBeenCalledWith(-1));
	});

	it('makes the entry itself when the router refuses it (a page with no route)', async () => {
		// Kit 3 refuses a shallow navigation to a URL that resolves to no route
		// (the client-rendered 404 page): 2.x's pushState resolved nothing. The
		// overlay's entry is made with the History API instead, its token kept
		// beside SvelteKit's own entry state, so the overlay stays open.
		// Kit 3.4.1's production message (in dev: `navigation_route_missing\n...`).
		goto.mockRejectedValue(
			new Error('https://svelte.dev/e/kit/navigation_route_missing'),
		);
		const fakeHistory = {
			state: {kit: 1} as Record<string, unknown> | null,
			go: vi.fn(),
			pushState: vi.fn(
				(state: Record<string, unknown>, _: string, url: URL) => {
					fakeHistory.state = state;
					(window as any).location.href = String(url);
				},
			),
			replaceState: vi.fn(
				(state: Record<string, unknown>, _: string, url: URL) => {
					fakeHistory.state = state;
					(window as any).location.href = String(url);
				},
			),
		};
		vi.stubGlobal('history', fakeHistory);
		const driver = createKitNavigationDriver();
		const notify = vi.fn();
		driver.start(notify);

		driver.push(new URL('https://a.b/nowhere/'), {overlayToken: 't1'});
		await vi.waitFor(() => expect(notify).toHaveBeenCalled());
		expect(fakeHistory.pushState).toHaveBeenCalledTimes(1);
		// SvelteKit's state for the entry is carried over, so its own popstate
		// handling still recognises the entries around it.
		expect(fakeHistory.state).toMatchObject({kit: 1});
		expect(driver.read().url.href).toBe('https://a.b/nowhere/');
		expect(driver.read().token).toBe('t1');

		notify.mockClear();
		driver.replace(new URL('https://a.b/nowhere/'), {});
		await vi.waitFor(() => expect(notify).toHaveBeenCalled());
		expect(fakeHistory.replaceState).toHaveBeenCalledTimes(1);
		expect(driver.read().token).toBeUndefined();
	});

	it('makes no entry of its own when the navigation fails otherwise', async () => {
		// Kit writes its entry before running the navigation hooks, so a hook
		// that throws rejects the goto AFTER the entry exists: a fallback there
		// would push a second one. Only the router's refusal falls back.
		goto.mockRejectedValue(new Error('an onNavigate hook threw'));
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const fakeHistory = {
			state: null,
			go: vi.fn(),
			pushState: vi.fn(),
			replaceState: vi.fn(),
		};
		vi.stubGlobal('history', fakeHistory);
		const driver = createKitNavigationDriver();
		const notify = vi.fn();
		driver.start(notify);
		driver.push(new URL('https://a.b/?op=1'), {overlayToken: 't1'});
		await vi.waitFor(() => expect(notify).toHaveBeenCalled());
		expect(fakeHistory.pushState).not.toHaveBeenCalled();
		expect(error).toHaveBeenCalled();
		expect(driver.read().token).toBeUndefined();
	});

	it('is attached after a real navigation, never a shallow one', () => {
		expect(attachesAfter({shallow: false})).toBe(true);
		expect(attachesAfter({shallow: true})).toBe(false);
	});
});
