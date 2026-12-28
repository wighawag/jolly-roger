/**
 * "WHERE YOU ARE NOTIFIED", the menu's list (demo-fixes DF19c): the account's
 * subscriptions in the app as the push server lists them (each with its
 * label, when it was last seen, and whether it is this one), with Remove for
 * one and "Stop all".
 *
 * Read when the menu's section opens, not before: listing is a signed request,
 * and for a wallet that never proved the account it asks the wallet once
 * (connect keeps the answer). Removing goes through the registration
 * (`./registration`), which also lets a sender that no place takes any more
 * know (the greetings' trigger is cancelled then), and the list is read again.
 *
 * `available` is whether there is anything to list: notifications configured
 * for this world and an account signed in.
 */
import {derived, writable, get, type Readable} from 'svelte/store';
import type {
	ListedSubscription,
	NotifiedAccount,
	PushRegistration,
} from './registration';

export type NotifiedPlace = ListedSubscription;

export type PlacesState = {
	/** notifications are configured here and an account is signed in */
	available: boolean;
	/** `closed` until the section opens */
	step: 'closed' | 'loading' | 'listed' | 'failed';
	/** the places, the last seen first (with `listed`) */
	places: NotifiedPlace[];
	/** a Remove or a "Stop all" is running */
	busy: boolean;
	/** why the list could not be read, or a removal failed */
	error?: unknown;
};

export type NotifiedPlaces = Readable<PlacesState> & {
	/** Reads the list (the section opened). */
	open(): Promise<void>;
	/** Forgets it (the section closed). */
	close(): void;
	/** Removes one place (this one included). */
	remove(id: string): Promise<void>;
	/** Removes every place of the account. */
	stopAll(): Promise<void>;
	acknowledgeError(): void;
};

export function createNotifiedPlaces(
	registration: PushRegistration,
): NotifiedPlaces {
	type Own = Omit<PlacesState, 'available'> & {of: NotifiedAccount};
	const own = writable<Own>({
		of: undefined,
		step: 'closed',
		places: [],
		busy: false,
	});
	let account: NotifiedAccount;

	const state = derived(
		[registration, registration.account, own] as const,
		([$registration, $account, $own]): PlacesState => {
			account = $account;
			const available =
				$registration.status !== 'not-configured' &&
				!!$account &&
				!registration.packagedApp;
			// a list read for another account is not this one's
			const mine =
				$own.of === $account
					? $own
					: {step: 'closed' as const, places: [], busy: false};
			const {of: _of, ...rest} = mine as Own;
			return {available, ...rest, step: available ? rest.step : 'closed'};
		},
	);

	async function read(of: NonNullable<NotifiedAccount>, busy = false) {
		try {
			const places = await registration.list();
			if (account === of) {
				own.update((state) => ({...state, of, step: 'listed', places, busy}));
			}
		} catch (error) {
			if (account === of) {
				own.set({of, step: 'failed', places: [], busy, error});
			}
		}
	}

	async function removing(action: () => Promise<void>) {
		const of = account;
		if (!of) return;
		own.update((state) => ({...state, of, busy: true, error: undefined}));
		await action();
		// the registration keeps the failure; the list says it too
		const registrationState = get(registration);
		const error =
			registrationState.status !== 'not-configured'
				? registrationState.error
				: undefined;
		await read(of, true);
		own.update((state) => ({
			...state,
			busy: false,
			...(error ? {error} : {}),
		}));
	}

	return {
		subscribe: state.subscribe,
		async open() {
			const of = account;
			if (!of) return;
			own.set({of, step: 'loading', places: [], busy: false});
			await read(of);
		},
		close() {
			own.set({of: undefined, step: 'closed', places: [], busy: false});
		},
		remove: (id) => removing(() => registration.remove(id)),
		stopAll: () => removing(() => registration.removeAll()),
		acknowledgeError() {
			own.update((state) => ({...state, error: undefined}));
			registration.acknowledgeError();
		},
	};
}

/** When a place was last seen, as the list says it: "seen 3 hours ago". */
export function seenAgo(lastSeen: number, now: number): string {
	const minutes = Math.floor((now - lastSeen) / 60_000);
	if (minutes < 1) return 'seen just now';
	const unit = (count: number, name: string) =>
		`seen ${count} ${name}${count === 1 ? '' : 's'} ago`;
	if (minutes < 60) return unit(minutes, 'minute');
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return unit(hours, 'hour');
	return unit(Math.floor(hours / 24), 'day');
}
