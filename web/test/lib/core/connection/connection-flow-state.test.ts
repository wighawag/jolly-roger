import {describe, it, expect, vi} from 'vitest';
import {get, writable, type Readable} from 'svelte/store';
import {
	CONNECTION_FLOW_MODALS,
	connectionFlowSlots,
	createConnectionFlowState,
	type ConnectionFlowGuest,
	type ConnectionFlowModal,
	type ConnectionFlowViewComponent,
} from '#lib/core/connection/connection-flow-state.js';

/**
 * The connection flow's state, headless (conquest-seams CB2a).
 *
 * What `ConnectionFlow.svelte` used to derive inside itself, now a store an app
 * can render its own views from: which modal is open on which step, the UI
 * state beside the connection (the wallet picker, the account picked, the
 * combined choose-and-sign-in in flight) and the actions. Each rule here is one
 * the component carried as a `$derived` before, so the parity record
 * (`connection-flow-parity.svelte.test.ts`) and this file say the same thing
 * from the two sides of the seam.
 */

const A1 = '0x1111111111111111111111111111111111111111';
const A2 = '0x2222222222222222222222222222222222222222';
const WALLET = {info: {name: 'Some Wallet', icon: '', uuid: 'w1', rdns: 'w1'}};

function fakeOverlay() {
	const state = writable({open: false});
	return {
		subscribe: state.subscribe,
		open: () => state.set({open: true}),
		close: () => state.set({open: false}),
		registerRenderer: () => () => {},
	};
}

function setup({
	targetStep = 'SignedIn',
	walletOnly = false,
	dispatching = 0,
	guest,
}: {
	targetStep?: string;
	walletOnly?: boolean;
	dispatching?: number;
	guest?: ConnectionFlowGuest;
} = {}) {
	const state = writable<Record<string, unknown>>({step: 'Idle', wallets: []});
	const calls: unknown[][] = [];
	let resolveSignature!: () => void;
	const record =
		(name: string, result?: () => unknown) =>
		(...args: unknown[]) => {
			calls.push([name, ...args]);
			return result?.();
		};
	const connection = {
		subscribe: state.subscribe,
		targetStep,
		walletOnly,
		chainId: '31337',
		chainInfo: {name: 'Test Chain'},
		cancel: record('cancel'),
		connect: record('connect', () => Promise.resolve()),
		connectToAddress: record('connectToAddress'),
		requestSignature: record(
			'requestSignature',
			() => new Promise<void>((r) => (resolveSignature = r)),
		),
		clearError: record('clearError'),
		acknowledgeAddressUnavailable: record('acknowledgeAddressUnavailable'),
		unlock: record('unlock'),
		switchWalletChain: record('switchWalletChain'),
		isTargetStepReached: (value: {step: string}) => value.step === 'SignedIn',
	};
	const overlay = fakeOverlay();
	const ledger = writable({dispatching, prompting: dispatching});
	const flow = createConnectionFlowState(connection as any, {
		name: 'connection',
		overlays: {use: () => overlay} as any,
		inFlight: {
			subscribe: ledger.subscribe,
			reconcile: async () => {},
			stopAwaiting: () => {},
		},
		dev: true,
		guest,
	});
	// The flow is read by a mounted component in the app: keep it subscribed.
	const stop = flow.subscribe(() => {});
	const set = (value: Record<string, unknown>) =>
		state.set({
			wallets: [],
			error: undefined,
			addressUnavailable: undefined,
			pendingRequests: [],
			...value,
		});
	return {
		flow,
		set,
		calls,
		overlay,
		stop,
		resolveSignature: () => resolveSignature(),
	};
}

const openOf = (flow: Readable<{open: Record<ConnectionFlowModal, boolean>}>) =>
	CONNECTION_FLOW_MODALS.filter((key) => get(flow).open[key]);

const connected = (address = A1, wallet: Record<string, unknown> = {}) => ({
	mechanism: {type: 'wallet', name: WALLET.info.name, address},
	wallets: [WALLET],
	wallet: {info: WALLET.info, status: 'connected', ...wallet},
});

describe('which modal is open', () => {
	it.each([
		['Idle', {}, []],
		['MechanismToChoose', {}, ['chooser']],
		['WalletToChoose', {}, ['chooser']],
		['WaitingForWalletConnection', {}, ['waitingForConnection']],
		['WalletConnected', connected(), ['confirmSignIn']],
		[
			'ChooseWalletAccount',
			connected(A1, {accounts: [A1, A2]}),
			['chooseAccount'],
		],
		[
			'WaitingForSignature',
			{...connected(), pendingRequests: [{id: 's', kind: 'signature'}]},
			['waitingForSignature', 'walletPrompt'],
		],
		['PopupLaunched', {popupClosed: false}, ['popup']],
		['SignedIn', connected(), []],
		[
			'SignedIn',
			{...connected(), pendingRequests: [{id: 't', kind: 'transaction'}]},
			['walletPrompt'],
		],
		['SignedIn', connected(A1, {invalidChainId: true}), ['networkSwitch']],
		[
			'SignedIn',
			{...connected(), addressUnavailable: {requested: A2, available: []}},
			['addressNeeded'],
		],
	] as const)('%s %j opens %j', (step, extra, expected) => {
		const {flow, set} = setup();
		set({step, ...extra});
		expect(openOf(flow)).toEqual(expected);
	});

	it('opens no confirm modal when the target is the wallet', () => {
		const {flow, set} = setup({
			targetStep: 'WalletConnected',
			walletOnly: true,
		});
		set({step: 'WalletConnected', ...connected()});
		expect(openOf(flow)).toEqual([]);
	});

	it('opens no network switch before the target is reached', () => {
		const {flow, set} = setup();
		set({step: 'WalletConnected', ...connected(A1, {invalidChainId: true})});
		expect(get(flow).open.networkSwitch).toBe(false);
	});
});

describe('playing as a guest', () => {
	const GUEST = {info: {name: 'Guest', icon: '', uuid: 'g', rdns: 'g'}};
	const theGuest = (offered: {known: boolean} | undefined = {known: false}) => {
		const connecting = writable(false);
		const play = vi.fn(async () => {});
		const offer = () => offered;
		return {walletName: 'Guest', connecting, play, offer};
	};

	it('is offered as the app says, and is no wallet of the list', () => {
		expect(get(setup().flow).guest).toBe(undefined);
		const none = {...theGuest(), offer: () => undefined};
		const nowhere = setup({guest: none}).flow;
		expect(get(nowhere).guest).toBe(undefined);
		void nowhere.playAsGuest();
		expect(none.play).not.toHaveBeenCalled();

		const guest = theGuest({known: true});
		const {flow, set} = setup({guest});
		set({step: 'MechanismToChoose', wallets: [GUEST, WALLET]});
		expect(get(flow).guest).toEqual({known: true});
		expect(get(flow).connection.wallets).toEqual([WALLET]);
		expect(get(flow).walletEntry).toBe('single');
		void flow.playAsGuest();
		expect(guest.play).toHaveBeenCalledTimes(1);
	});

	it('says nothing of a wallet while they connect, and says a failure', () => {
		const guest = theGuest();
		const {flow, set} = setup({guest});
		const waits = {
			mechanism: {type: 'wallet', name: 'Guest'},
			wallets: [GUEST],
		};
		guest.connecting.set(true);
		for (const step of [
			'WaitingForWalletConnection',
			'WalletConnected',
			'WaitingForSignature',
		]) {
			set({step, ...waits});
			expect(openOf(flow)).toEqual([]);
		}
		set({step: 'Idle', error: {message: 'no', reason: 'failed'}});
		expect(openOf(flow)).toEqual(['failure']);
		guest.connecting.set(false);
		set({step: 'WaitingForSignature', ...connected()});
		expect(openOf(flow)).toEqual(['waitingForSignature']);
	});

	it('is tried again as a guest, on any page, and a wallet as that wallet', () => {
		const guest = {...theGuest(), offer: () => undefined};
		const {flow, set, calls} = setup({guest});
		const attempt = (name: string) => {
			const mechanism = {type: 'wallet', name};
			set({step: 'WaitingForWalletConnection', mechanism});
			set({step: 'Idle', error: {message: 'no', reason: 'wallet-timeout'}});
			flow.retry();
		};
		attempt('Guest');
		expect(guest.play).toHaveBeenCalledTimes(1);
		expect(calls).toEqual([['clearError']]);
		attempt('Some Wallet');
		expect(guest.play).toHaveBeenCalledTimes(1);
		expect(calls.at(-1)).toEqual([
			'connect',
			{type: 'wallet', name: 'Some Wallet'},
		]);
	});
});

describe('the pickers wait for a failure', () => {
	it('shows the failure, not the chooser, while one rests on the connection', () => {
		const {flow, set} = setup();
		set({
			step: 'MechanismToChoose',
			error: {message: 'no', reason: 'wallet-rejected'},
		});
		expect(openOf(flow)).toEqual(['failure']);
		set({step: 'MechanismToChoose'});
		expect(openOf(flow)).toEqual(['chooser']);
	});

	it('shows a failure only on the resting steps', () => {
		const {flow, set} = setup();
		set({
			step: 'WaitingForWalletConnection',
			error: {message: 'no', reason: 'failed'},
		});
		expect(openOf(flow)).toEqual(['waitingForConnection']);
	});

	it('opens the wallet picker only while choosing, and closes it on a choice', () => {
		const {flow, set, calls} = setup();
		set({step: 'MechanismToChoose', wallets: [WALLET, WALLET]});
		flow.openWalletPicker();
		expect(openOf(flow)).toEqual(['chooser', 'walletPicker']);
		set({
			step: 'MechanismToChoose',
			error: {message: 'no', reason: 'wallet-rejected'},
		});
		expect(openOf(flow)).toEqual(['failure']);
		set({step: 'MechanismToChoose', wallets: [WALLET, WALLET]});
		flow.connectWallet('Some Wallet');
		expect(openOf(flow)).toEqual(['chooser']);
		expect(calls).toEqual([['connect', {type: 'wallet', name: 'Some Wallet'}]]);
	});
});

describe('choosing an account and signing in, in one step', () => {
	it('hides the confirm modal while the adopt-then-sign is in flight', async () => {
		const {flow, set, calls, resolveSignature} = setup();
		set({step: 'ChooseWalletAccount', ...connected(A1, {accounts: [A1, A2]})});
		expect(get(flow).selectedAccount).toBe(A1);
		flow.chooseAccount(A2);
		expect(get(flow).selectedAccount).toBe(A2);

		const done = flow.chooseAndSignIn();
		expect(get(flow).signingInFromChooser).toBe(true);
		expect(calls).toEqual([['connectToAddress', A2]]);

		// the transient step between adoption and the signature request
		set({step: 'WalletConnected', ...connected(A2)});
		expect(openOf(flow)).toEqual([]);

		await Promise.resolve();
		await Promise.resolve();
		resolveSignature();
		await done;
		expect(get(flow).signingInFromChooser).toBe(false);
		// resting on WalletConnected afterwards, the confirm screen is the fallback
		expect(openOf(flow)).toEqual(['confirmSignIn']);
	});
});

describe('the escape hatch', () => {
	it('is offered while waiting, asks first, and the question dies with its subject', () => {
		const {flow, set, overlay} = setup();
		set({
			step: 'WaitingForSignature',
			...connected(),
			pendingRequests: [{id: 's', kind: 'signature'}],
		});
		expect(get(flow).escapable).toBe(true);
		expect(get(flow).dismissable).toBe(false);
		flow.askStopWaiting();
		expect(get(flow).open.stopWaiting).toBe(true);
		flow.keepWaiting();
		expect(get(flow).open.stopWaiting).toBe(false);
		flow.askStopWaiting();
		set({step: 'SignedIn', ...connected()});
		expect(get(overlay).open).toBe(false);
		expect(get(flow).open.stopWaiting).toBe(false);
	});

	it('stops waiting through wallet-activity, which cancels only when nothing is lost', async () => {
		const {flow, set, calls} = setup();
		set({
			step: 'WaitingForSignature',
			...connected(),
			pendingRequests: [{id: 's', kind: 'signature'}],
		});
		flow.askStopWaiting();
		await flow.stopWaiting();
		expect(get(flow).open.stopWaiting).toBe(false);
		expect(calls).toEqual([['cancel']]);
	});

	it('refuses a stray click while the app dispatches', () => {
		const {flow, set} = setup({dispatching: 1});
		set({step: 'MechanismToChoose', wallets: [WALLET]});
		expect(get(flow).dismissable).toBe(false);
		expect(get(flow).escapable).toBe(true);
	});
});

describe('the actions', () => {
	it('retries the wallet the failed attempt was waiting on', () => {
		const {flow, set, calls} = setup();
		set({
			step: 'WaitingForWalletConnection',
			mechanism: {type: 'wallet', name: 'Other Wallet'},
		});
		set({
			step: 'MechanismToChoose',
			error: {message: 'slow', reason: 'wallet-unresponsive'},
		});
		expect(get(flow).failure?.retry).toBe(true);
		flow.retry();
		expect(calls).toEqual([
			['clearError'],
			['connect', {type: 'wallet', name: 'Other Wallet'}],
		]);
	});

	it('signs in with an email only where the flow signs in', () => {
		const signIn = setup();
		signIn.flow.signInWithEmail('a@b.c');
		expect(signIn.calls).toEqual([
			['connect', {type: 'email', mode: 'otp', email: 'a@b.c'}],
		]);
		const walletOnly = setup({targetStep: 'WalletConnected', walletOnly: true});
		walletOnly.flow.signInWithEmail('a@b.c');
		expect(walletOnly.calls).toEqual([]);
	});

	it('describes the chooser', () => {
		const {flow, set} = setup();
		set({step: 'MechanismToChoose', wallets: [WALLET, WALLET]});
		expect(get(flow).hasOtherSignInOptions).toBe(true);
		expect(get(flow).walletEntry).toBe('collapsed');
		expect(get(flow).dev).toBe(true);
	});
});

describe('the slots: which view renders each modal', () => {
	const core = Object.fromEntries(
		CONNECTION_FLOW_MODALS.map((key) => [
			key,
			{key} as unknown as ConnectionFlowViewComponent,
		]),
	) as Record<ConnectionFlowModal, ConnectionFlowViewComponent>;
	const app = (name: string) =>
		(() => name) as unknown as ConnectionFlowViewComponent;

	function opened(keys: ConnectionFlowModal[]) {
		const open = Object.fromEntries(
			CONNECTION_FLOW_MODALS.map((key) => [key, keys.includes(key)]),
		) as Record<ConnectionFlowModal, boolean>;
		return writable({open});
	}

	const summary = (slots: {key: string; core: boolean; open: boolean}[]) =>
		slots
			.filter((slot) => slot.open)
			.map((slot) => `${slot.key}:${slot.core ? 'core' : 'app'}`);

	it("are core's, in core's order, when the app names no view", () => {
		const state = opened(['chooser', 'walletPrompt']);
		const slots = get(connectionFlowSlots(state, core, undefined));
		expect(slots.map((slot) => slot.key)).toEqual([...CONNECTION_FLOW_MODALS]);
		expect(summary(slots)).toEqual(['chooser:core', 'walletPrompt:core']);
	});

	it('replace exactly their modal, the rest staying core', () => {
		const state = opened(['chooser', 'walletPrompt']);
		const slots = get(
			connectionFlowSlots(state, core, {chooser: app('chooser')}),
		);
		expect(summary(slots)).toEqual(['chooser:app', 'walletPrompt:core']);
		// both stay mounted: core's closed, the app's open, right after it
		expect(
			slots
				.filter((slot) => slot.key === 'chooser')
				.map((slot) => [slot.core, slot.open]),
		).toEqual([
			[true, false],
			[false, true],
		]);
	});

	it("hand back to core's modal while a view does not show", () => {
		const state = opened(['waitingForSignature']);
		const shows = writable(true);
		const slots = connectionFlowSlots(state, core, {
			waitingForSignature: {component: app('signature'), shows},
		});
		expect(summary(get(slots))).toEqual(['waitingForSignature:app']);
		shows.set(false);
		expect(summary(get(slots))).toEqual(['waitingForSignature:core']);
	});

	it('cover the modals they restate, only while they show', () => {
		const state = opened(['waitingForSignature', 'walletPrompt']);
		const shows = writable(true);
		const slots = connectionFlowSlots(state, core, {
			waitingForSignature: {
				component: app('signature'),
				shows,
				covers: ['walletPrompt'],
			},
		});
		expect(summary(get(slots))).toEqual(['waitingForSignature:app']);
		shows.set(false);
		expect(summary(get(slots))).toEqual([
			'waitingForSignature:core',
			'walletPrompt:core',
		]);
		// not while its own modal is closed either
		shows.set(true);
		state.set({
			open: {...get(state).open, waitingForSignature: false},
		});
		expect(summary(get(slots))).toEqual(['walletPrompt:core']);
	});
});
