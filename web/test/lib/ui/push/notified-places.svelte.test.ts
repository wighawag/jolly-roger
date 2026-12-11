import {describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {writable} from 'svelte/store';
import NotifiedPlacesRow from '#lib/ui/push/NotifiedPlacesRow.svelte';
import type {NotifiedPlaces, PlacesState} from '#lib/push/places.js';

/**
 * "Where you are notified" in the account menu (demo-fixes DF19c): the list
 * read when the row opens, each place with its label, when it was last seen
 * and "this one", a Remove each, and "Stop all" asked twice.
 */
const NOW = 1_000_000_000_000;

function fakePlaces(initial: Partial<PlacesState> = {}) {
	const state = writable<PlacesState>({
		available: true,
		step: 'closed',
		places: [],
		busy: false,
		...initial,
	});
	const places: NotifiedPlaces = {
		subscribe: state.subscribe,
		open: vi.fn(async () => {
			state.update((s) => ({
				...s,
				step: 'listed',
				places: [
					{
						id: 'a',
						label: 'Safari on iPhone, Home Screen app',
						lastSeen: NOW - 3 * 3_600_000,
						senders: ['triggers'],
						current: false,
					},
					{
						id: 'b',
						label: 'Firefox on Linux',
						lastSeen: NOW - 30_000,
						senders: null,
						current: true,
					},
				],
			}));
		}),
		close: vi.fn(),
		remove: vi.fn(async () => {}),
		stopAll: vi.fn(async () => {}),
		acknowledgeError: vi.fn(),
	};
	return {places, state};
}

describe('Where you are notified', () => {
	it('reads the list on opening, and shows each place with Remove', async () => {
		const {places} = fakePlaces();
		const screen = await render(NotifiedPlacesRow, {places, now: NOW});
		expect(places.open).not.toHaveBeenCalled();

		await screen.getByTestId('notified-places-toggle').click();
		expect(places.open).toHaveBeenCalledOnce();
		const rows = screen.getByTestId('notified-place');
		await expect
			.element(rows.nth(0))
			.toHaveTextContent('Safari on iPhone, Home Screen app');
		await expect.element(rows.nth(0)).toHaveTextContent('seen 3 hours ago');
		await expect
			.element(rows.nth(1))
			.toHaveTextContent(/Firefox on Linux\s*this one/);
		await expect.element(rows.nth(1)).toHaveTextContent('seen just now');

		await rows.nth(0).getByTestId('notified-place-remove').click();
		expect(places.remove).toHaveBeenCalledWith('a');
	});

	it('asks before stopping all', async () => {
		const {places} = fakePlaces();
		const screen = await render(NotifiedPlacesRow, {places, now: NOW});
		await screen.getByTestId('notified-places-toggle').click();

		await screen.getByTestId('notified-places-stop-all').click();
		expect(places.stopAll).not.toHaveBeenCalled();
		await expect
			.element(screen.getByTestId('notified-places-confirm'))
			.toHaveTextContent('Stop all?');
		await screen.getByTestId('notified-places-stop-all-yes').click();
		expect(places.stopAll).toHaveBeenCalledOnce();
	});

	it('is not shown when there is nothing to list', async () => {
		const {places} = fakePlaces({available: false});
		const screen = await render(NotifiedPlacesRow, {places, now: NOW});
		await expect
			.element(screen.getByTestId('notified-places'))
			.not.toBeInTheDocument();
	});

	it('never calls a place a device or a browser', async () => {
		const {places} = fakePlaces();
		const screen = await render(NotifiedPlacesRow, {places, now: NOW});
		await screen.getByTestId('notified-places-toggle').click();
		await screen.getByTestId('notified-places-stop-all').click();
		const text = screen.container.textContent ?? '';
		// the labels are the client's ("Safari on iPhone"), not the app's words
		const own = text
			.replace('Safari on iPhone, Home Screen app', '')
			.replace('Firefox on Linux', '');
		expect(own).not.toMatch(/device|browser/i);
	});
});
