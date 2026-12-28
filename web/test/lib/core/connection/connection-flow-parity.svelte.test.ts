import {describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {writable} from 'svelte/store';
import Harness from './ConnectionFlowParityHarness.svelte';

/**
 * WHAT THE CONNECTION FLOW PUTS ON SCREEN, STATE BY STATE, recorded.
 *
 * Written against the flow as it was before its state moved into
 * `connection-flow-state.ts` and its modals into `flow/` (conquest-seams CB2a),
 * and kept so the move, and anything after it, is held to the same record: for
 * each scripted connection state, which dialogs are open in the system layer,
 * in their DOM order (which is their stacking order within the layer, see
 * core/ui/modal/modal.svelte), with their title, their text and their buttons
 * (a close X is listed as a button, so whether a dialog may be dismissed is in
 * the record too), and which actions reached the connection.
 *
 * The snapshot file is the record. A change to it is a change to what the user
 * sees, so it is reviewed as one, never refreshed to make a test pass.
 */

const A1 = '0x1111111111111111111111111111111111111111';
const A2 = '0x2222222222222222222222222222222222222222';
const WALLET = {info: {name: 'Some Wallet', icon: '', uuid: 'w1', rdns: 'w1'}};
const OTHER = {info: {name: 'Other Wallet', icon: '', uuid: 'w2', rdns: 'w2'}};

const clean = (text: string | null | undefined) =>
	(text ?? '').replace(/\s+/g, ' ').trim();

const contents = () => [
	...document.querySelectorAll<HTMLElement>(
		'#--layer-system [data-slot="dialog-content"]',
	),
];

function openDialogs() {
	return contents()
		.filter((el) => el.getAttribute('data-state') === 'open')
		.map((el) => ({
			title: clean(el.querySelector('[data-slot="dialog-title"]')?.textContent),
			text: clean(el.textContent),
			buttons: [...el.querySelectorAll('button')].map(
				(b) =>
					(clean(b.textContent) || b.getAttribute('aria-label') || '?') +
					(b.disabled ? ' [disabled]' : ''),
			),
			inputs: el.querySelectorAll('input').length,
		}));
}

/** Wait for the open dialogs to stop changing and every exit to finish. */
async function settle() {
	let last = '';
	let stable = 0;
	for (let i = 0; i < 200; i++) {
		await new Promise((r) => setTimeout(r, 25));
		const closing = contents().some(
			(el) => el.getAttribute('data-state') !== 'open',
		);
		const now = JSON.stringify(openDialogs());
		if (!closing && now === last) {
			if (++stable >= 3) return;
		} else stable = 0;
		last = now;
	}
}

function clickIn(label: string, within?: string) {
	const button = contents()
		.filter((el) => el.getAttribute('data-state') === 'open')
		.filter((el) => !within || clean(el.textContent).includes(within))
		.flatMap((el) => [...el.querySelectorAll<HTMLButtonElement>('button')])
		.find((b) => clean(b.textContent).includes(label));
	if (!button) throw new Error(`no button "${label}" in an open dialog`);
	button.click();
}

function ledger(dispatching = 0, prompting = 0) {
	const store = writable({dispatching, prompting});
	return {
		subscribe: store.subscribe,
		set: (d: number, p: number) => store.set({dispatching: d, prompting: p}),
		reconcile: async () => {},
		stopAwaiting: () => {},
	};
}

type Step =
	| {label: string; state: Record<string, unknown>}
	| {label: string; click: string; within?: string}
	| {label: string; ledger: [number, number]}
	| {label: string; resolveSignature: true};

async function run(
	steps: Step[],
	{
		targetStep = 'SignedIn',
		walletOnly = false,
		dispatching = 0,
		prompting = 0,
	} = {},
) {
	const state = writable<Record<string, unknown>>({
		step: 'Idle',
		wallets: [],
		error: undefined,
		addressUnavailable: undefined,
		pendingRequests: [],
	});
	const calls: unknown[][] = [];
	let resolveSignature!: () => void;
	const signature = {
		promise: new Promise<void>((r) => (resolveSignature = r)),
	};
	const inFlight = ledger(dispatching, prompting);
	render(Harness, {state, calls, signature, targetStep, walletOnly, inFlight});
	await settle();

	const record: unknown[] = [];
	for (const step of steps) {
		if ('state' in step)
			state.set({
				wallets: [],
				error: undefined,
				addressUnavailable: undefined,
				pendingRequests: [],
				...step.state,
			});
		else if ('click' in step) clickIn(step.click, step.within);
		else if ('ledger' in step) inFlight.set(...step.ledger);
		else resolveSignature();
		await settle();
		record.push({
			step: step.label,
			dialogs: openDialogs(),
			calls: calls.splice(0),
		});
	}
	return record;
}

const connected = (address = A1, wallet: Record<string, unknown> = {}) => ({
	mechanism: {type: 'wallet', name: WALLET.info.name, address},
	wallets: [WALLET],
	wallet: {info: WALLET.info, status: 'connected', ...wallet},
});

const failure = (reason: string, message = 'it failed') => ({
	message,
	reason,
});

describe('the connection flow, state by state (parity record)', () => {
	it('chooses, with sign-in options (email beside the wallets)', async () => {
		expect(
			await run([
				{label: 'idle', state: {step: 'Idle'}},
				{label: 'no wallet', state: {step: 'MechanismToChoose'}},
				{
					label: 'one wallet',
					state: {step: 'MechanismToChoose', wallets: [WALLET]},
				},
				{label: 'connect the one wallet', click: 'Connect Some Wallet'},
				{
					label: 'two wallets, collapsed',
					state: {step: 'MechanismToChoose', wallets: [WALLET, OTHER]},
				},
				{label: 'picker opened', click: 'Connect a Wallet'},
				{label: 'picker back', click: 'Back'},
				{label: 'picker opened again', click: 'Connect a Wallet'},
				{label: 'picker choose', click: 'Other Wallet'},
				{
					label: 'wallet to choose',
					state: {step: 'WalletToChoose', wallets: [WALLET, OTHER]},
				},
				{label: 'dev mode', click: 'Dev Mode'},
			]),
		).toMatchSnapshot();
	});

	it('chooses, wallet only', async () => {
		expect(
			await run(
				[
					{label: 'no wallet', state: {step: 'WalletToChoose'}},
					{label: 'cancel', click: 'Cancel'},
					{
						label: 'two wallets, listed',
						state: {step: 'MechanismToChoose', wallets: [WALLET, OTHER]},
					},
					{label: 'choose from the list', click: 'Other Wallet'},
				],
				{targetStep: 'WalletConnected', walletOnly: true},
			),
		).toMatchSnapshot();
	});

	it('fails, and retries the wallet it was waiting on', async () => {
		expect(
			await run([
				{
					label: 'waiting for the wallet',
					state: {
						step: 'WaitingForWalletConnection',
						mechanism: {type: 'wallet', name: OTHER.info.name},
						wallets: [WALLET, OTHER],
					},
				},
				{
					label: 'unresponsive, resting on the chooser',
					state: {
						step: 'MechanismToChoose',
						wallets: [WALLET, OTHER],
						error: failure('wallet-unresponsive'),
					},
				},
				{label: 'try again', click: 'Try again'},
				{
					label: 'rejected, resting on idle',
					state: {step: 'Idle', error: failure('wallet-rejected')},
				},
				{label: 'dismiss', click: 'Dismiss'},
				{
					label: 'a failure on another step shows nothing',
					state: {step: 'WaitingForWalletConnection', error: failure('failed')},
				},
			]),
		).toMatchSnapshot();
	});

	it('confirms the account, and follows a swap', async () => {
		expect(
			await run([
				{label: 'connected', state: {step: 'WalletConnected', ...connected()}},
				{label: 'sign in', click: 'Sign In'},
				{
					label: 'swapped',
					state: {
						step: 'WalletConnected',
						...connected(A1, {accountChanged: A2}),
					},
				},
				{label: 'cancel', click: 'Cancel'},
			]),
		).toMatchSnapshot();
	});

	it('shows nothing to confirm when the target is the wallet', async () => {
		expect(
			await run(
				[
					{
						label: 'connected',
						state: {step: 'WalletConnected', ...connected()},
					},
				],
				{targetStep: 'WalletConnected', walletOnly: true},
			),
		).toMatchSnapshot();
	});

	it('chooses an account and signs in, in one step', async () => {
		const choosing = {
			step: 'ChooseWalletAccount',
			...connected(A1, {accounts: [A1, A2]}),
		};
		expect(
			await run([
				{label: 'choose an account', state: choosing},
				{label: 'pick the second', click: A2.slice(2, 6)},
				{label: 'sign in', click: 'Sign In'},
				{
					label: 'adopted, signature not yet asked',
					state: {step: 'WalletConnected', ...connected(A2)},
				},
				{
					label: 'waiting for the signature',
					state: {
						step: 'WaitingForSignature',
						...connected(A2),
						pendingRequests: [{id: 's1', kind: 'signature'}],
					},
				},
				{label: 'signed', resolveSignature: true},
				{label: 'signed in', state: {step: 'SignedIn', ...connected(A2)}},
			]),
		).toMatchSnapshot();
	});

	it('chooses an account, wallet only', async () => {
		expect(
			await run(
				[
					{
						label: 'choose an account',
						state: {
							step: 'ChooseWalletAccount',
							...connected(A1, {accounts: [A1, A2]}),
						},
					},
					{label: 'pick', click: A2.slice(2, 6)},
				],
				{targetStep: 'WalletConnected', walletOnly: true},
			),
		).toMatchSnapshot();
	});

	it('waits on the wallet, and offers the escape hatch', async () => {
		expect(
			await run([
				{
					label: 'waiting for the signature',
					state: {
						step: 'WaitingForSignature',
						...connected(),
						pendingRequests: [{id: 's1', kind: 'signature'}],
					},
				},
				{label: 'ask to stop waiting', click: 'Stop waiting'},
				{label: 'keep waiting', click: 'Keep waiting'},
				{label: 'ask again', click: 'Stop waiting'},
				{
					label: 'the wallet answers under the question',
					state: {step: 'SignedIn', ...connected()},
				},
				{
					label: 'waiting again',
					state: {
						step: 'WaitingForSignature',
						...connected(),
						pendingRequests: [{id: 's2', kind: 'signature'}],
					},
				},
				{label: 'ask to stop waiting', click: 'Stop waiting'},
				{
					label: 'stop waiting',
					click: 'Stop waiting',
					within: 'still has this signature request',
				},
			]),
		).toMatchSnapshot();
	});

	it('launches the popup', async () => {
		expect(
			await run([
				{
					label: 'popup open',
					state: {step: 'PopupLaunched', popupClosed: false},
				},
				{
					label: 'popup closed',
					state: {step: 'PopupLaunched', popupClosed: true},
				},
				{label: 'abort', click: 'abort'},
			]),
		).toMatchSnapshot();
	});

	it('waits for the browser of a packaged app, with a way out', async () => {
		expect(
			await run([
				{
					label: 'the browser is open',
					state: {
						step: 'PopupLaunched',
						popupClosed: false,
						signInUrl: 'https://wallet.example/login/?id=1',
					},
				},
				{label: 'cancel', click: 'Cancel'},
			]),
		).toMatchSnapshot();
	});

	it('asks to confirm in the wallet, and to unlock it', async () => {
		expect(
			await run([
				{
					label: 'a transaction in the wallet',
					state: {
						step: 'SignedIn',
						...connected(),
						pendingRequests: [{id: 't1', kind: 'transaction'}],
					},
				},
				{
					label: 'locked',
					state: {
						step: 'SignedIn',
						...connected(A1, {status: 'locked'}),
						pendingRequests: [{id: 't1', kind: 'transaction'}],
					},
				},
				{label: 'unlock', click: 'Unlock'},
			]),
		).toMatchSnapshot();
	});

	it('asks for another account', async () => {
		expect(
			await run([
				{
					label: 'switch account',
					state: {
						step: 'SignedIn',
						...connected(),
						addressUnavailable: {
							requested: A2,
							selected: A1,
							available: [A1],
							walletName: 'Some Wallet',
						},
					},
				},
				{label: 'dismiss', click: 'Dismiss'},
				{
					label: 'locked: unlock',
					state: {
						step: 'SignedIn',
						...connected(),
						addressUnavailable: {requested: A2, available: []},
					},
				},
			]),
		).toMatchSnapshot();
	});

	it('switches the network', async () => {
		expect(
			await run([
				{
					label: 'wrong chain',
					state: {step: 'SignedIn', ...connected(A1, {invalidChainId: true})},
				},
				{label: 'switch', click: 'Switch'},
				{
					label: 'adding the chain',
					state: {
						step: 'SignedIn',
						...connected(A1, {
							invalidChainId: true,
							switchingChain: 'addingChain',
						}),
					},
				},
				{
					label: 'wrong chain before the target is reached',
					state: {
						step: 'WalletConnected',
						...connected(A1, {invalidChainId: true}),
					},
				},
			]),
		).toMatchSnapshot();
	});

	it('refuses a stray click while the app dispatches', async () => {
		expect(
			await run(
				[
					{
						label: 'wrong chain while dispatching',
						state: {
							step: 'SignedIn',
							...connected(A1, {invalidChainId: true}),
						},
					},
					{label: 'dispatch settles', ledger: [0, 0]},
					{label: 'dispatching again', ledger: [1, 1]},
					{
						label: 'choosing while dispatching',
						state: {step: 'MechanismToChoose', wallets: [WALLET]},
					},
				],
				{dispatching: 1, prompting: 1},
			),
		).toMatchSnapshot();
	});
});

it('records something (guards the guard)', async () => {
	const record = await run([
		{
			label: 'one wallet',
			state: {step: 'MechanismToChoose', wallets: [WALLET]},
		},
	]);
	await vi.waitFor(() =>
		expect((record[0] as {dialogs: unknown[]}).dialogs.length).toBe(1),
	);
});
