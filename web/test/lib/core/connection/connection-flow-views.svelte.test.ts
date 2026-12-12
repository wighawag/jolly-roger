import {describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {writable} from 'svelte/store';
import Harness from './ConnectionFlowParityHarness.svelte';
import AppView from './AppView.svelte';
import type {ConnectionFlowViews} from '#lib/core/connection/connection-flow-state.js';

/**
 * An app's views in the connection flow (conquest-seams CB2a, the `views`
 * prop): a view replaces exactly its modal, every other modal stays core's; a
 * view that does not show hands its modal back to core's at run time; a view
 * covers the core modals it restates only while it shows.
 */

const WALLET = {info: {name: 'Some Wallet', icon: '', uuid: 'w1', rdns: 'w1'}};
const A1 = '0x1111111111111111111111111111111111111111';

const openTitles = () =>
	[
		...document.querySelectorAll<HTMLElement>(
			'#--layer-system [data-slot="dialog-content"]',
		),
	]
		.filter((el) => el.getAttribute('data-state') === 'open')
		.map(
			(el) =>
				el
					.querySelector('[data-slot="dialog-title"]')
					?.textContent?.replace(/\s+/g, ' ')
					.trim() ?? '',
		);

const appViews = () =>
	[...document.querySelectorAll<HTMLElement>('[data-app-view]')].map(
		(el) => el.dataset.appView,
	);

function setup(views: ConnectionFlowViews) {
	const state = writable<Record<string, unknown>>({
		step: 'Idle',
		wallets: [],
		pendingRequests: [],
	});
	render(Harness, {
		state,
		calls: [],
		signature: {promise: new Promise<void>(() => {})},
		views,
	});
	return state;
}

const waitingForSignature = {
	step: 'WaitingForSignature',
	mechanism: {type: 'wallet', name: WALLET.info.name, address: A1},
	wallets: [WALLET],
	wallet: {info: WALLET.info, status: 'connected'},
	pendingRequests: [{id: 's1', kind: 'signature'}],
};

describe("an app's views in the connection flow", () => {
	it('replace exactly their modal, the rest staying core', async () => {
		const state = setup({chooser: AppView});
		state.set({
			step: 'MechanismToChoose',
			wallets: [WALLET],
			pendingRequests: [],
		});
		await vi.waitFor(() => expect(appViews()).toEqual(['MechanismToChoose']));
		expect(openTitles()).toEqual([]);

		// another step: core's modal, the app's view gone
		state.set(waitingForSignature);
		await vi.waitFor(() =>
			expect(openTitles()).toEqual([
				'Please sign',
				'Confirm the signature request in your wallet',
			]),
		);
		expect(appViews()).toEqual([]);
	});

	it("hand the modal back to core's while they do not show", async () => {
		const shows = writable(true);
		const state = setup({
			waitingForSignature: {component: AppView, shows},
		});
		state.set(waitingForSignature);
		await vi.waitFor(() => expect(appViews()).toEqual(['WaitingForSignature']));
		expect(openTitles()).toEqual([
			'Confirm the signature request in your wallet',
		]);

		shows.set(false);
		await vi.waitFor(() =>
			expect(openTitles()).toEqual([
				'Please sign',
				'Confirm the signature request in your wallet',
			]),
		);
		expect(appViews()).toEqual([]);
	});

	it('cover the prompt they restate, only while they show', async () => {
		const shows = writable(true);
		const state = setup({
			waitingForSignature: {
				component: AppView,
				shows,
				covers: ['walletPrompt'],
			},
		});
		state.set(waitingForSignature);
		await vi.waitFor(() => expect(appViews()).toEqual(['WaitingForSignature']));
		await vi.waitFor(() => expect(openTitles()).toEqual([]));

		// handed back: core's modal and its prompt both return
		shows.set(false);
		await vi.waitFor(() =>
			expect(openTitles()).toEqual([
				'Please sign',
				'Confirm the signature request in your wallet',
			]),
		);

		// a prompt on another step is not covered
		shows.set(true);
		state.set({
			...waitingForSignature,
			step: 'SignedIn',
			pendingRequests: [{id: 't1', kind: 'transaction'}],
		});
		await vi.waitFor(() =>
			expect(openTitles()).toEqual(['Confirm the transaction in your wallet']),
		);
		expect(appViews()).toEqual([]);
	});

	it("reach core's escape hatch through the flow", async () => {
		const state = setup({
			waitingForSignature: {component: AppView, covers: ['walletPrompt']},
		});
		state.set(waitingForSignature);
		await vi.waitFor(() => expect(appViews()).toEqual(['WaitingForSignature']));
		document
			.querySelector<HTMLButtonElement>('[data-app-view] button')!
			.click();
		await vi.waitFor(() =>
			expect(openTitles()).toEqual([
				'Your wallet still has this signature request',
			]),
		);
	});
});
