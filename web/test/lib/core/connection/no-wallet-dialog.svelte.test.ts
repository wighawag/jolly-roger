import {afterEach, describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import Harness from './NoWalletFlowHarness.svelte';
import {
	NO_WEBSITE,
	type PageAddress,
} from '#lib/core/connection/page-address.js';

const address = vi.hoisted(() => ({
	current: undefined as unknown,
	askedFor: undefined as string | undefined,
}));
vi.mock('#lib/core/connection/page-address.js', async (original) => {
	const real = (await original()) as {
		pageAddress: (site?: string) => PageAddress;
	};
	return {
		...real,
		pageAddress: (site?: string) => {
			address.askedFor = site;
			return address.current ?? real.pageAddress(site);
		},
	};
});

/**
 * The "No Wallet Detected" dialog offers ONE Cancel.
 *
 * The flow draws its own Cancel under the wallet entry whenever the dialog has
 * no other sign-in option, and that is exactly when it shows NoWalletFlow in
 * its primary layout. NoWalletFlow used to be handed `onCancel` and drew a
 * second one beside it (demo-fixes DF2, seen on a phone with no wallet app).
 */
describe('the no-wallet dialog', () => {
	it('has a single Cancel, and it cancels the connection', async () => {
		const onCancel = vi.fn();
		const screen = await render(Harness, {onCancel});

		const dialog = () => document.querySelector('[role="dialog"]');
		await vi.waitFor(() =>
			expect(dialog()?.textContent).toMatch(/No Wallet (Detected|App Found)/),
		);

		const cancels = [...dialog()!.querySelectorAll('button')].filter(
			(b) => b.textContent?.trim() === 'Cancel',
		);
		expect(cancels).toHaveLength(1);

		await screen.getByRole('button', {name: 'Cancel', exact: true}).click();
		expect(onCancel).toHaveBeenCalledOnce();
	});
});

/** "Open in Wallet App" and "Copy URL", which a phone with no wallet is offered. */
describe('the page to open in a wallet app', () => {
	afterEach(() => {
		address.current = undefined;
		vi.restoreAllMocks();
	});

	async function open() {
		vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
			'Mozilla/5.0 (Linux; Android 16; Pixel 8a) Mobile',
		);
		const copy = vi
			.spyOn(navigator.clipboard, 'writeText')
			.mockResolvedValue(undefined);
		const screen = await render(Harness, {
			onCancel: () => {},
			website: 'https://game.example',
		});
		await screen.getByText('Open in Wallet App').click();
		return {screen, copy};
	}

	it('is this page on a website', async () => {
		const {screen, copy} = await open();
		await screen.getByText('Copy URL to Clipboard').click();
		expect(copy).toHaveBeenCalledWith(window.location.href);
	});

	it("is the website's in a packaged app", async () => {
		address.current = {href: 'https://game.example/play/?game=0xAb'};
		const {screen, copy} = await open();
		await screen.getByText('Copy URL to Clipboard').click();
		expect(copy).toHaveBeenCalledWith('https://game.example/play/?game=0xAb');
		expect(address.askedFor).toBe('https://game.example');
	});

	it('is said to be missing where the app has no website, and offers no wallet', async () => {
		address.current = {missing: 'website'};
		const {screen} = await open();
		await expect
			.element(screen.getByTestId('no-website'))
			.toHaveTextContent(NO_WEBSITE);
		await expect
			.element(screen.getByText('Copy URL to Clipboard'))
			.not.toBeInTheDocument();
	});
});
