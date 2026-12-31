import {derived, get, writable, type Readable} from 'svelte/store';
import type {AutoAccount} from '#lib/core/auto-account/index.js';
import type {ChainConnection} from '#lib/core/connection/types.js';
import {sameAddress} from '#lib/core/utils/ethereum/address.js';
import type {Arrivals} from './arrivals.js';
import {
	currentPhrase,
	otherPhrases,
	switchPlayer,
	type PlayerStorage,
} from './players.js';
import {playerAddress, privateLink, readPrivateLink} from './private-link.js';

/** Where the other players of a browser are kept, unless the app says. */
export const OTHER_PLAYERS = 'other-players';
/** Set for the page that opens after a switch: its player is brought in. */
const SWITCHED = 'device-link:switched';
/** What is not yet synced is waited for this long before a switch. */
const LAST_WORDS_MS = 3_000;

export type DeviceLinkState = {
	/**
	 * What a private link opened here has to be asked or told: this browser has
	 * another player (`switch`), or the link lost a part (`broken`).
	 */
	asks?: 'switch' | 'broken';
	/** The other players of this browser. */
	others: readonly `0x${string}`[];
	/** Whether the one connected is the player a private link would carry. */
	mine: boolean;
	/** Nobody can be switched to now: an action, or another switch, is under way. */
	busy: boolean;
};

/**
 * CONTINUING ON ANOTHER DEVICE, and as another player of this one.
 *
 * It says who, never with what: a player's words are given out in one place
 * only, the link asked for by `link()`.
 */
export type DeviceLink = Readable<DeviceLinkState> & {
	/** The private link of the player connected; none for a wallet of their own. */
	link(): string | undefined;
	/** Looks again at who else played here, for another tab may have switched. */
	refresh(): void;
	/** Goes on as another player of this browser: the page is opened again. */
	playAs(address: `0x${string}`): Promise<void>;
	/** Goes on as the player of the link that was opened. */
	accept(): Promise<void>;
	/** Stays as before; or the broken link was read about. */
	dismiss(): void;
	/**
	 * Signs in the player this browser has, if it has one, so that what is theirs
	 * shows before a first action.
	 */
	comeBack(): Promise<void>;
	start(): () => void;
};

/** What a window is to this. */
export type DeviceLinkBrowser = {
	location: Pick<Location, 'origin' | 'pathname' | 'reload'>;
	localStorage: PlayerStorage;
	sessionStorage: PlayerStorage;
};

/** The server's: nobody plays there. */
const NOWHERE: DeviceLinkBrowser = (() => {
	const empty = {getItem: () => null, setItem() {}, removeItem() {}};
	return {
		location: {origin: '', pathname: '', reload() {}},
		localStorage: empty,
		sessionStorage: empty,
	};
})();

/**
 * Takes in the player of the private link this page was opened with, when the
 * browser has none yet. Called BEFORE the wallet is made, which reads its key
 * once. Gives what is left to do.
 */
export function takeArrival(
	storage: PlayerStorage,
	arrivals: Arrivals,
	othersKey: string,
):
	| {kind: 'new' | 'other'; phrase: string}
	| {kind: 'same' | 'broken'}
	| undefined {
	const hash = arrivals.take();
	const brought = hash === undefined ? undefined : readPrivateLink(hash);
	if (!brought) return undefined;
	const {phrase} = brought;
	if (!phrase) return {kind: 'broken'};
	const current = currentPhrase(storage);
	if (current === phrase) return {kind: 'same'};
	if (current) return {kind: 'other', phrase};
	switchPlayer(storage, othersKey, phrase);
	return {kind: 'new', phrase};
}

export function createDeviceLink(params: {
	/** The window; undefined on the server, where it does nothing. */
	browser: DeviceLinkBrowser | undefined;
	connection: ChainConnection;
	autoAccount: Pick<AutoAccount, 'connect' | 'subscribe'>;
	/** The browser's own wallet, as the connection names it. */
	walletName: string;
	arrivals: Arrivals;
	/** What `takeArrival` gave for the link this page was opened with. */
	arrived: ReturnType<typeof takeArrival>;
	othersKey: string;
	/** What else the private link opens (`?match=7`). */
	query?: () => string;
	/** Whether an action is under way, which a switch would cut. */
	acting: Readable<boolean>;
	/** Sends what this browser still has to share, while it is this player's. */
	beforeSwitch?: () => Promise<unknown>;
}): DeviceLink {
	const {
		browser = NOWHERE,
		connection,
		autoAccount,
		othersKey,
		acting,
	} = params;
	const {localStorage, sessionStorage} = browser;

	/** The player of a link this browser may switch to, never in the store. */
	let brought: string | undefined;
	const asks = writable<DeviceLinkState['asks']>(undefined);
	const others = writable<readonly `0x${string}`[]>([]);
	const switching = writable(false);

	const mine = () => {
		const $connection = get(connection);
		if (!connection.isTargetStepReached($connection)) return undefined;
		const phrase = currentPhrase(localStorage);
		return phrase &&
			sameAddress($connection.account.address, playerAddress(phrase))
			? phrase
			: undefined;
	};
	const PREPARING: ReadonlySet<string> = new Set(['account', 'gas', 'setup']);
	const busy = derived(
		[acting, switching, autoAccount],
		([$acting, $switching, $auto]) =>
			$acting || $switching || PREPARING.has($auto.step),
	);
	const isMine = derived(connection, () => mine() !== undefined);
	const {subscribe} = derived(
		[asks, others, isMine, busy],
		([$asks, $others, $mine, $busy]): DeviceLinkState => ({
			...($asks ? {asks: $asks} : {}),
			others: $others,
			mine: $mine,
			busy: $busy,
		}),
	);

	const refresh = () =>
		others.set(otherPhrases(localStorage, othersKey).map(playerAddress));

	function ask(arrival: ReturnType<typeof takeArrival>) {
		brought = arrival?.kind === 'other' ? arrival.phrase : undefined;
		if (arrival?.kind === 'other') asks.set('switch');
		else if (arrival?.kind === 'broken') asks.set('broken');
		else asks.set(undefined);
	}

	async function become(phrase: string) {
		if (get(busy)) return;
		switching.set(true);
		try {
			await Promise.race([
				params.beforeSwitch?.(),
				new Promise((resolve) => setTimeout(resolve, LAST_WORDS_MS)),
			]).catch((error) => console.warn('left without the last sync', error));
			connection.disconnect();
			switchPlayer(localStorage, othersKey, phrase);
			sessionStorage.setItem(SWITCHED, '1');
			browser.location.reload();
		} catch (error) {
			// the page stays as it is, so it must be usable
			switching.set(false);
			throw error;
		}
	}

	let coming: Promise<void> | undefined;
	async function bring() {
		const phrase = currentPhrase(localStorage);
		if (!phrase) return;
		await autoAccount.connect();
		const $connection = get(connection);
		// Whoever the kept sign-in brings back is checked: the last page may have
		// been left in the middle of an action, by a player another one took the
		// place of since.
		if (
			!('account' in $connection) ||
			sameAddress($connection.account.address, playerAddress(phrase))
		)
			return;
		connection.disconnect();
		await autoAccount.connect();
	}
	const comeBack = () =>
		(coming ??= bring().finally(() => (coming = undefined)));

	/** The first the page knows of who it comes back as, if anybody. */
	function whoIsBack(then: (isAnother: boolean) => void): () => void {
		let done = false;
		let stop: (() => void) | undefined;
		stop = connection.subscribe(($connection) => {
			if (done || ($connection.step === 'Idle' && $connection.loading)) return;
			done = true;
			stop?.();
			const phrase = currentPhrase(localStorage);
			then(
				// a wallet of the player's own is theirs to be on
				'account' in $connection &&
					$connection.mechanism.type === 'wallet' &&
					$connection.mechanism.name === params.walletName &&
					!!phrase &&
					!sameAddress($connection.account.address, playerAddress(phrase)),
			);
		});
		if (done) stop();
		return () => {
			done = true;
			stop?.();
		};
	}

	return {
		subscribe,
		refresh,
		comeBack,
		link() {
			const phrase = mine();
			return phrase && privateLink(browser.location, phrase, params.query?.());
		},
		async playAs(address) {
			const phrase = otherPhrases(localStorage, othersKey).find((p) =>
				sameAddress(playerAddress(p), address),
			);
			if (phrase) await become(phrase);
		},
		async accept() {
			if (brought) await become(brought);
		},
		dismiss: () => ask(undefined),
		start() {
			const back = () =>
				comeBack().catch((error) => console.warn('player not back', error));
			// asked from here, not at construction: the server knows of no link
			ask(params.arrived);
			let stopWatching = () => {};
			if (params.arrived?.kind === 'new' || sessionStorage.getItem(SWITCHED)) {
				sessionStorage.removeItem(SWITCHED);
				void back();
			} else
				stopWatching = whoIsBack((isAnother) => {
					if (isAnother) void back();
				});
			const stopArrivals = params.arrivals.onArrival(() => {
				const arrival = takeArrival(localStorage, params.arrivals, othersKey);
				// taken in, but this page's wallet was made without it
				if (arrival?.kind === 'new') {
					connection.disconnect();
					sessionStorage.setItem(SWITCHED, '1');
					browser.location.reload();
				} else ask(arrival);
			});
			return () => {
				stopWatching();
				stopArrivals();
			};
		},
	};
}
