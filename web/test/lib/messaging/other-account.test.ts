// QA F23: a clicked direct message for another account than the one connected
// says so, with F22's words, and offers to switch to it.
import {describe, expect, it, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import {
	createOtherAccountNotices,
	otherAccountNotice,
	switchToAccount,
} from '#lib/messaging/other-account.js';
import {createNotificationsService} from '#lib/core/notifications/index.js';

const ALICE = '0x1111111111111111111111111111111111111111';
const BOB = '0x2222222222222222222222222222222222222222';
const CAROL = '0x3333333333333333333333333333333333333333';

describe('otherAccountNotice', () => {
	it('says whom it is for, as F22 does for a greeting', () => {
		const dm = {recipient: ALICE, with: BOB, connected: CAROL} as const;
		expect(otherAccountNotice(dm, () => {})).toMatchObject({
			title: 'New message',
			body: 'For another account (0x1111...1111): from 0x2222...2222',
			action: {label: 'Switch account'},
		});
		expect(
			otherAccountNotice({...dm, connected: undefined}, () => {}).body,
		).toBe('For 0x1111...1111: from 0x2222...2222');
	});

	// DF12a: nobody is connected, so there is no account to switch from
	it('offers to sign in when nobody is connected', () => {
		const dm = {recipient: ALICE, with: BOB, connected: undefined} as const;
		expect(otherAccountNotice(dm, () => {}).action?.label).toBe('Sign in');
	});
});

describe('createOtherAccountNotices', () => {
	it('switches to the recipient on the action, and opens the conversation once it is connected', () => {
		const service = createNotificationsService();
		const account = writable<{address: string} | undefined>({address: CAROL});
		const connectTo = vi.fn();
		const open = vi.fn();
		const notice = createOtherAccountNotices({
			notify: service.add,
			switchTo: connectTo,
			account,
			open,
		});

		notice({recipient: ALICE, with: BOB, connected: CAROL});
		const [shown] = get(service);
		expect(shown.body).toBe(
			'For another account (0x1111...1111): from 0x2222...2222',
		);
		service.onAction(shown.id);
		expect(connectTo).toHaveBeenCalledWith(ALICE);
		expect(open).not.toHaveBeenCalled();

		account.set({address: ALICE.toUpperCase().replace('0X', '0x')});
		expect(open).toHaveBeenCalledWith(BOB);
		// once
		account.set({address: CAROL});
		account.set({address: ALICE});
		expect(open).toHaveBeenCalledTimes(1);
	});

	it('opens at once when the recipient is already connected by the time of the action', () => {
		const service = createNotificationsService();
		const account = writable<{address: string} | undefined>(undefined);
		const connectTo = vi.fn();
		const open = vi.fn();
		const notice = createOtherAccountNotices({
			notify: service.add,
			switchTo: connectTo,
			account,
			open,
		});
		notice({recipient: ALICE, with: BOB, connected: undefined});
		account.set({address: ALICE});
		service.onAction(get(service)[0].id);
		expect(open).toHaveBeenCalledWith(BOB);
		expect(connectTo).not.toHaveBeenCalled();
	});
});

// DF12a: with nobody connected the notice offers to sign in, and its action
// signs in as the recipient (`switchToAccount` decides how, when clicked)
describe('createOtherAccountNotices, nobody connected', () => {
	it('says "Sign in", asks for the recipient on the action, and opens the conversation once it is the one connected', () => {
		const service = createNotificationsService();
		const account = writable<{address: string} | undefined>(undefined);
		const switchTo = vi.fn();
		const open = vi.fn();
		const notice = createOtherAccountNotices({
			notify: service.add,
			switchTo,
			account,
			open,
		});
		notice({recipient: ALICE, with: BOB, connected: undefined});
		const [shown] = get(service);
		expect(shown.action?.label).toBe('Sign in');
		service.onAction(shown.id);
		expect(switchTo).toHaveBeenCalledWith(ALICE);

		// signed in as someone else: nothing opens
		account.set({address: CAROL});
		expect(open).not.toHaveBeenCalled();
		account.set({address: ALICE});
		expect(open).toHaveBeenCalledWith(BOB);
	});
});

describe('switchToAccount', () => {
	function connection(state: {wallet?: unknown; step: string}) {
		const store = writable(state);
		return {
			subscribe: store.subscribe,
			connectToAddress: vi.fn(),
			disconnect: vi.fn(),
			ensureConnected: vi.fn(async () => {}),
		};
	}

	it('asks the wallet for the address, when the account is a wallet', () => {
		const c = connection({step: 'SignedIn', wallet: {accounts: [CAROL]}});
		switchToAccount(c, ALICE);
		expect(c.connectToAddress).toHaveBeenCalledWith(ALICE);
		expect(c.disconnect).not.toHaveBeenCalled();
		expect(c.ensureConnected).not.toHaveBeenCalled();
	});

	// DF12b: an email or social account has no wallet to ask
	it('signs out, then opens the sign-in, for an account with no wallet', () => {
		const c = connection({step: 'SignedIn'});
		switchToAccount(c, ALICE);
		expect(c.connectToAddress).not.toHaveBeenCalled();
		expect(c.disconnect).toHaveBeenCalledTimes(1);
		expect(c.ensureConnected).toHaveBeenCalledTimes(1);
		expect(c.disconnect.mock.invocationCallOrder[0]).toBeLessThan(
			c.ensureConnected.mock.invocationCallOrder[0],
		);
	});

	// DF12a: nobody to sign out
	it('opens the sign-in with nobody connected', () => {
		const c = connection({step: 'Idle'});
		switchToAccount(c, ALICE);
		expect(c.disconnect).not.toHaveBeenCalled();
		expect(c.ensureConnected).toHaveBeenCalledTimes(1);
	});

	// a wallet connected but not signed in (a sign-in not kept): the wallet is
	// asked for the recipient, not for whichever account it is on
	it('asks a wallet not signed in for the address too', () => {
		const c = connection({
			step: 'WalletConnected',
			wallet: {accounts: [CAROL]},
		});
		switchToAccount(c, ALICE);
		expect(c.connectToAddress).toHaveBeenCalledWith(ALICE);
	});

	it('takes a cancelled sign-in quietly', async () => {
		const c = connection({step: 'SignedIn'});
		c.ensureConnected.mockRejectedValueOnce(new Error('cancelled'));
		expect(() => switchToAccount(c, ALICE)).not.toThrow();
		await Promise.resolve();
	});
});
