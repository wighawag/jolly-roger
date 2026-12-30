/**
 * ONE KIND OF NOTIFICATION, ON OR OFF HERE: whether this subscription accepts
 * one sender's pushes (`./registration`), as a line or a switch renders it
 * (demo-fixes DF19c). The greetings toggle (`./notifications`) is one, with
 * the trigger service's trigger on top; the messages pane's (`with/messaging`)
 * is another, missiv needing nothing more.
 *
 * `on` is this subscription registered for the account AND accepting the
 * sender; registered without it is `off` (turning it on then changes the
 * senders, no new subscription). Every other state is the registration's.
 */
import {derived, type Readable} from 'svelte/store';
import type {PushStatus} from '@push-notification/client';
import type {
	PushElsewhere,
	PushRegistration,
	RegistrationState,
	WorkerAbsence,
} from './registration';

export type SwitchState =
	| {status: 'not-configured'}
	| {
			status: PushStatus | 'no-worker';
			/** with `no-worker`: why there is none */
			worker?: WorkerAbsence;
			/** with `unsupported`: where push is to be had (DF9) */
			hint?: PushElsewhere;
			/** this is a packaged app, not a site in a browser: a view's words differ */
			packaged?: true;
			/** pushes arrive only while the app is open */
			onlyWhileOpen?: true;
			/** an action is running */
			busy: boolean;
			/** the last failure, until acknowledged */
			error?: unknown;
			/**
			 * the OTHER accounts (lowercased) this subscription is registered for
			 * in the app; undefined while unknown, and while it is registered here
			 * for the account without this sender (nothing to switch then)
			 */
			otherAccounts?: string[];
	  };

export type NotificationSwitch = Readable<SwitchState> & {
	/** the sender this switch is for */
	readonly sender: string;
	/** Accepts the sender here (registers this subscription first if needed). */
	enable(): Promise<void>;
	/** As `enable()`, and this subscription leaves the app's other accounts. */
	switchHere(): Promise<void>;
	/** whether `enable()` from off makes this subscription the account's alone */
	readonly oneAccountPerDevice: boolean;
	/** Gets an account: what the line offers at `no-account`. */
	signIn(): Promise<void>;
	/** Stops the sender here (removes the subscription once it accepts no sender). */
	disable(): Promise<void>;
	acknowledgeError(): void;
};

/** The switch's view of the registration's state. */
export function switchState(
	registration: Pick<PushRegistration, 'accepts'>,
	state: RegistrationState,
	sender: string,
): SwitchState {
	if (state.status === 'not-configured') return state;
	const {accepted: _accepted, subscriptionId: _id, ...rest} = state;
	if (state.status === 'on' && !registration.accepts(state, sender)) {
		return {...rest, status: 'off', otherAccounts: undefined};
	}
	return rest;
}

export function createNotificationSwitch(
	registration: PushRegistration,
	sender: string,
): NotificationSwitch {
	const state = derived(registration, ($registration) =>
		switchState(registration, $registration, sender),
	);
	return {
		subscribe: state.subscribe,
		sender,
		oneAccountPerDevice: registration.oneAccountPerDevice,
		enable: async () => {
			await registration.accept(sender);
		},
		switchHere: async () => {
			await registration.accept(sender, {replaceOtherAccounts: true});
		},
		signIn: () => registration.signIn(),
		disable: async () => {
			await registration.refuse(sender);
		},
		acknowledgeError: () => registration.acknowledgeError(),
	};
}
