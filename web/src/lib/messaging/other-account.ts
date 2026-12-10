/**
 * A CLICKED DIRECT MESSAGE FOR ANOTHER ACCOUNT, SAID SO (QA F23, F22's
 * remainder).
 *
 * A device can receive pushes for an account other than the one connected
 * (one account per device until the user switches it, QA F21; always in an app
 * that keeps several). missiv 0.5 names the push's `recipient`, so a click on
 * one (the worker's, or the hand-off the page read from its URL) does not open
 * a conversation the connected account is not in: the app's own notification
 * says whom it is for, with F22's words ("For another account (0x..)", "For
 * 0x.." when nobody is connected), and offers to switch to that account (to
 * sign in, when nobody is connected: DF12), then opens the conversation once
 * it is the one connected.
 */
import {get, type Readable} from 'svelte/store';
import type {NotificationToAdd} from '#lib/core/notifications/index.js';
import {truncateHex} from '#lib/core/utils/format/hex.js';
import type {OtherAccountDM} from './panel';

/**
 * The notification shown for `dm`, its action switching to the recipient, or
 * signing in when nobody is connected (no account to switch from, DF12).
 */
export function otherAccountNotice(
	dm: OtherAccountDM,
	action: () => void,
): NotificationToAdd {
	const who = truncateHex(dm.recipient);
	const prefix = dm.connected ? `For another account (${who})` : `For ${who}`;
	return {
		title: 'New message',
		body: `${prefix}: from ${truncateHex(dm.with)}`,
		action: {
			label: dm.connected ? 'Switch account' : 'Sign in',
			command: action,
		},
	};
}

/** What `switchToAccount` uses of connect's connection. */
export type SwitchableConnection = Readable<{wallet?: unknown}> & {
	connectToAddress(address: `0x${string}`): void;
	disconnect(): void;
	ensureConnected(): Promise<unknown>;
};

/**
 * Switch the connection to `address` (DF12). A wallet is asked for it
 * (connect's `connectToAddress`, which waits for the wallet to move to it). An
 * account with no wallet (email, social) cannot be asked, and connect's
 * `connectToAddress` throws for it: it is signed out, and the sign-in opens,
 * for the user to sign in as that account. A cancelled sign-in is no error.
 */
export function switchToAccount(
	connection: SwitchableConnection,
	address: `0x${string}`,
): void {
	if (get(connection).wallet) {
		connection.connectToAddress(address);
		return;
	}
	connection.disconnect();
	connection.ensureConnected().catch(() => {});
}

/**
 * What `openConversationsFromClicks` calls for a DM for another account: show
 * the notice; its action asks for the recipient (`switchTo`, or `signIn` when
 * nobody is connected) and opens the conversation once `account` is the
 * recipient. A later notice replaces the wait of an earlier one.
 */
export function createOtherAccountNotices(options: {
	notify: (notification: NotificationToAdd) => void;
	/** switch the connected account to `address` (`switchToAccount`) */
	switchTo: (address: `0x${string}`) => void;
	/** sign in, when nobody is connected */
	signIn: () => void;
	account: Readable<{address: string} | undefined>;
	open: (address: `0x${string}`) => void;
}): (dm: OtherAccountDM) => void {
	let waiting: (() => void) | undefined;
	return (dm) => {
		options.notify(
			otherAccountNotice(dm, () => {
				waiting?.();
				let done = false;
				let stop: (() => void) | undefined;
				const finish = () => {
					done = true;
					stop?.();
					if (waiting === finish) waiting = undefined;
				};
				stop = options.account.subscribe((account) => {
					if (done || account?.address.toLowerCase() !== dm.recipient) return;
					finish();
					options.open(dm.with);
				});
				if (done) {
					stop();
					return;
				}
				waiting = finish;
				if (dm.connected) {
					options.switchTo(dm.recipient);
				} else {
					options.signIn();
				}
			}),
		);
	};
}
