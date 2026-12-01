import {beforeEach, describe, expect, it, vi} from 'vitest';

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
vi.mock('$app/state', () => ({
	page: {state: {}, url: new URL('https://a.b/')},
}));

const {createKitNavigationDriver, attachesAfter} =
	await import('../../../src/lib/kit/navigation-driver.ts');

beforeEach(() => {
	goto.mockReset();
	goto.mockResolvedValue();
});

describe('the SvelteKit navigation driver', () => {
	it('pushes an entry by a shallow goto, with its state', () => {
		const state = {overlayToken: 't1'};
		createKitNavigationDriver().push(new URL('https://a.b/?op=1'), state);
		expect(goto).toHaveBeenCalledWith(new URL('https://a.b/?op=1'), {
			shallow: true,
			state,
		});
	});

	it('replaces the entry by a shallow goto with replace', () => {
		const state = {overlayToken: 't2'};
		createKitNavigationDriver().replace(new URL('https://a.b/'), state);
		expect(goto).toHaveBeenCalledWith(new URL('https://a.b/'), {
			shallow: true,
			replace: true,
			state,
		});
	});

	it('is attached after a real navigation, never a shallow one', () => {
		expect(attachesAfter({shallow: false})).toBe(true);
		expect(attachesAfter({shallow: true})).toBe(false);
	});
});
