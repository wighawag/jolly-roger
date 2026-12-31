import {beforeEach, describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {writable} from 'svelte/store';
import type {DeviceLink, DeviceLinkState} from '#lib/core/device-link/index.js';
import type {DeviceLinkDeclaration} from '#lib/context/device-link.js';
import {createNavigationService} from '#lib/core/navigation/index.js';
import {createOverlayRegistry} from '#lib/core/ui/overlay/index.js';
import OwnAddition from './OwnAddition.svelte';

/**
 * THE MENU'S LINE AND ITS WINDOW, and what an app may change of them without
 * editing either: its words, its place, its additions, or none of it.
 */
const app = vi.hoisted(() => ({
	declared: {} as DeviceLinkDeclaration | undefined,
	context: {} as Record<string, unknown>,
}));
vi.mock('#lib', () => ({getAppContext: () => app.context}));
vi.mock('#lib/context/device-link.js', () => ({
	deviceLinkDeclaration: () => app.declared,
}));

const {default: Harness} = await import('./Harness.svelte');
const {deviceLinkPrompt} = await import('#lib/ui/device-link/index.js');

const OTHER = '0x51be000000000000000000000000000000000000';

function world(state: Partial<DeviceLinkState> = {}) {
	const store = writable<DeviceLinkState>({
		others: [],
		mine: true,
		busy: false,
		...state,
	});
	const deviceLink = {
		subscribe: store.subscribe,
		link: vi.fn(() => 'https://game.example/#private=x'),
		refresh: vi.fn(),
		playAs: vi.fn(async () => {}),
		accept: vi.fn(async () => {}),
		dismiss: vi.fn(() => store.update(({asks: _, ...rest}) => rest)),
		comeBack: vi.fn(async () => {}),
		start: () => () => {},
	} satisfies DeviceLink;
	const navigation = createNavigationService();
	const overlays = createOverlayRegistry(navigation);
	app.context = {deviceLink, overlays, navigation};
	return {store, deviceLink, overlays};
}

beforeEach(() => {
	app.declared = {};
});

describe('continuing on another device', () => {
	it('is a line in the menu, whose window copies the private link', async () => {
		const {deviceLink} = world();
		const written = vi
			.spyOn(navigator.clipboard, 'writeText')
			.mockResolvedValue();
		const screen = await render(Harness, {deviceLink});
		await screen
			.getByRole('button', {name: 'Continue on another device'})
			.click();
		const dialog = screen.getByRole('dialog');
		await expect
			.element(dialog.getByText('This link is for you only.'))
			.toBeVisible();
		await expect
			.element(dialog.getByText('Other players on this device'))
			.not.toBeInTheDocument();
		await dialog.getByRole('button', {name: 'Copy my private link'}).click();
		expect(written).toHaveBeenCalledWith('https://game.example/#private=x');
		await expect.element(dialog.getByText(/^Copied/)).toBeVisible();
		// not on screen, which may be looked at by somebody else
		expect(document.body.textContent).not.toContain('#private=');
	});

	it('shows the link when the browser does not let it be copied', async () => {
		const {deviceLink} = world();
		vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error());
		const screen = await render(Harness, {deviceLink});
		await screen.getByTestId('device-link-open').click();
		await screen.getByTestId('device-link-copy').click();
		await expect
			.element(screen.getByText('https://game.example/#private=x'))
			.toBeVisible();
	});

	it('says when something did not work, and where there is no link to give', async () => {
		const {store, deviceLink} = world({failed: true});
		const screen = await render(Harness, {deviceLink});
		await screen.getByTestId('device-link-open').click();
		await expect
			.element(screen.getByRole('alert'))
			.toHaveTextContent('That did not work');
		store.update((s) => ({...s, noAddress: true}));
		await expect
			.element(screen.getByTestId('device-link-copy'))
			.not.toBeInTheDocument();
		await expect
			.element(screen.getByText(/packaged without the address/))
			.toBeVisible();
	});

	it('is not there for whoever has a wallet of their own', async () => {
		const {deviceLink} = world({mine: false});
		const screen = await render(Harness, {deviceLink});
		await expect
			.element(screen.getByTestId('device-link-open'))
			.not.toBeInTheDocument();
	});

	it('offers the other players of this browser, but not during an action', async () => {
		const {store, deviceLink} = world({others: [OTHER], busy: true});
		const screen = await render(Harness, {deviceLink});
		await screen.getByTestId('device-link-open').click();
		const other = screen.getByRole('button', {
			name: /0x51be… Play as this one/,
		});
		await expect.element(other).toBeDisabled();
		store.update((s) => ({...s, busy: false}));
		await other.click();
		expect(deviceLink.playAs).toHaveBeenCalledWith(OTHER);
	});

	it('asks before the player of a link takes the place of another', async () => {
		const {store, deviceLink} = world({asks: 'switch'});
		const screen = await render(Harness, {deviceLink});
		await expect
			.element(screen.getByText('This browser already has a player'))
			.toBeVisible();
		await screen
			.getByRole('button', {name: 'Play as the one in the link'})
			.click();
		expect(deviceLink.accept).toHaveBeenCalled();
		await screen.getByRole('button', {name: 'Stay as I am'}).click();
		await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();

		store.update((s) => ({...s, asks: 'broken'}));
		await expect
			.element(screen.getByText('That private link is not complete'))
			.toBeVisible();
		await expect
			.element(screen.getByTestId('device-link-accept'))
			.not.toBeInTheDocument();
	});
});

describe('an app shapes it', () => {
	it('with its own words, the others being the framework’s', async () => {
		app.declared = {
			words: {menu: 'Your player', title: 'Your ship', copy: 'Copy it'},
		};
		const {deviceLink} = world();
		const screen = await render(Harness, {deviceLink});
		await screen.getByRole('button', {name: 'Your player'}).click();
		const dialog = screen.getByRole('dialog', {name: 'Your ship'});
		await expect
			.element(dialog.getByRole('button', {name: 'Copy it'}))
			.toBeVisible();
		await expect
			.element(dialog.getByText('This link is for you only.'))
			.toBeVisible();
	});

	it('from a place of its own, with no line in the menu', async () => {
		app.declared = {menu: false};
		const {deviceLink, overlays} = world();
		const screen = await render(Harness, {deviceLink});
		expect(screen.getByTestId('menu').element().textContent?.trim()).toBe('');
		overlays.use(deviceLinkPrompt).open();
		await expect.element(screen.getByRole('dialog')).toBeVisible();
	});

	it('with what it adds, at the end of the window', async () => {
		app.declared = {adds: OwnAddition};
		const {deviceLink} = world();
		const screen = await render(Harness, {deviceLink});
		await screen.getByTestId('device-link-open').click();
		await expect.element(screen.getByTestId('own-addition')).toBeVisible();
	});

	it('or has none of it', async () => {
		app.declared = undefined;
		world();
		app.context.deviceLink = undefined;
		const screen = await render(Harness, {deviceLink: undefined});
		expect(screen.getByTestId('menu').element().textContent?.trim()).toBe('');
	});
});
