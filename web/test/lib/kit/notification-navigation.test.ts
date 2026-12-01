import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

/**
 * Where a click on a push notification takes the app (QA F19): in place for a
 * page of the app, as a document for anything else, and as a document too when
 * the router will not take it. SvelteKit 3's `goto` REJECTS a URL that resolves
 * to no route of the app (2.x only logged), and a notification's URL is written
 * by whoever sent the push, so that rejection must still land the user there.
 */
const goto = vi.fn<(url: string) => Promise<void>>();
vi.mock('$app/navigation', () => ({goto: (url: string) => goto(url)}));

const {openFromNotification} =
	await import('../../../src/lib/kit/notification-navigation.ts');

const assign = vi.fn<(url: string) => void>();

beforeEach(() => {
	goto.mockReset();
	assign.mockReset();
	vi.stubGlobal('location', {
		href: 'https://app.example/ipfs/cid/',
		origin: 'https://app.example',
		assign,
	});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('openFromNotification', () => {
	it('routes a page of the app in place', async () => {
		goto.mockResolvedValue();
		openFromNotification('https://app.example/ipfs/cid/messages/');
		await vi.waitFor(() =>
			expect(goto).toHaveBeenCalledWith(
				'https://app.example/ipfs/cid/messages/',
			),
		);
		expect(assign).not.toHaveBeenCalled();
	});

	it('loads another origin as a document', () => {
		openFromNotification('https://elsewhere.example/');
		expect(assign).toHaveBeenCalledWith('https://elsewhere.example/');
		expect(goto).not.toHaveBeenCalled();
	});

	it('loads the URL as a document when the router rejects it', async () => {
		goto.mockRejectedValue(new Error('Cannot navigate: no matching route'));
		openFromNotification('https://app.example/ipfs/cid/not-a-route/');
		await vi.waitFor(() =>
			expect(assign).toHaveBeenCalledWith(
				'https://app.example/ipfs/cid/not-a-route/',
			),
		);
	});
});
