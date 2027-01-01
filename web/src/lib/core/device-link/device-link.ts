import {derived, get, writable, type Readable} from 'svelte/store';
import type {AutoAccount} from '#lib/core/auto-account/index.js';
import type {ChainConnection} from '#lib/core/connection/types.js';
import {sameAddress} from '#lib/core/utils/ethereum/address.js';
import type {Arrivals} from './arrivals.js';
import {
	currentPhrase,
	otherPhrases,
	setAside,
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
	/** The last thing asked did not work, and nothing changed. */
	failed?: true;
	/** This page has no address another device could open: a packaged app's. */
	noAddress?: true;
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
	location: Pick<Location, 'reload'>;
	localStorage: PlayerStorage;
	sessionStorage: PlayerStorage;
};

/** The server's: nobody plays there. */
const NOWHERE: DeviceLinkBrowser = (() => {
	const empty = {getItem: () => null, setItem() {}, removeItem() {}};
	return {
		location: {reload() {}},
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
	/** Where the player of this browser is kept (./players.ts). */
	wallet?: string,
):
	| {kind: 'new' | 'other' | 'same'; phrase: string}
	| {kind: 'broken'}
	| undefined {
	const hash = arrivals.take();
	const brought = hash === undefined ? undefined : readPrivateLink(hash);
	if (!brought) return undefined;
	const {phrase} = brought;
	if (!phrase) return {kind: 'broken'};
	const current = currentPhrase(storage, wallet);
	if (current === phrase) return {kind: 'same', phrase};
	if (current) return {kind: 'other', phrase};
	try {
		switchPlayer(storage, othersKey, phrase, wallet);
	} catch (error) {
		// asked about then, where a second refusal is said
		console.error('the player of the link was not kept', error);
		return {kind: 'other', phrase};
	}
	return {kind: 'new', phrase};
}

export function createDeviceLink(params: {
	/** The window; undefined on the server, where it does nothing. */
	browser: DeviceLinkBrowser | undefined;
	connection: ChainConnection;
	autoAccount: Pick<AutoAccount, 'connect' | 'subscribe'>;
	/** The browser's own wallet, as the connection names it. */
	walletName: string;
	/** Where that wallet keeps its player (./players.ts). */
	walletStorage?: string;
	/**
	 * The player of this browser is a guest: connected when they ask, and not by
	 * the next action. So a link of theirs opened here asks for them.
	 */
	byRequest?: boolean;
	arrivals: Arrivals;
	/** What `takeArrival` gave for the link this page was opened with. */
	arrived: ReturnType<typeof takeArrival>;
	othersKey: string;
	/** Has the browser's wallet forget the player it holds, who is set aside. */
	forget: () => void;
	/**
	 * This page as another device can open it: a packaged app's own address opens
	 * on that device only, so there it is the website's, or none.
	 */
	page: () => {origin: string; pathname: string} | undefined;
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
		walletStorage,
		acting,
	} = params;
	const {localStorage, sessionStorage} = browser;

	/** The player of a link this browser may switch to, never in the store. */
	let brought: string | undefined;
	const asks = writable<DeviceLinkState['asks']>(undefined);
	const others = writable<readonly `0x${string}`[]>([]);
	const switching = writable(false);
	const failed = writable(false);

	/** A wallet, or a sign-in, that the player brought: theirs to be on. */
	const isTheirOwn = ($connection: ReturnType<typeof now>) =>
		'account' in $connection &&
		!(
			$connection.mechanism.type === 'wallet' &&
			$connection.mechanism.name === params.walletName
		);
	const now = () => get(connection);
	const isAnother = ($connection: ReturnType<typeof now>, phrase: string) =>
		'account' in $connection &&
		!sameAddress($connection.account.address, playerAddress(phrase));

	const mine = () => {
		const $connection = get(connection);
		if (!connection.isTargetStepReached($connection)) return undefined;
		const phrase = currentPhrase(localStorage, walletStorage);
		return phrase &&
			sameAddress($connection.account.address, playerAddress(phrase))
			? phrase
			: undefined;
	};
	const PREPARING: ReadonlySet<string> = new Set(['account', 'gas', 'setup']);
	const isPreparing = () => PREPARING.has(get(autoAccount).step);
	const busy = derived(
		[acting, switching, autoAccount],
		([$acting, $switching, $auto]) =>
			$acting || $switching || PREPARING.has($auto.step),
	);
	const isMine = derived(connection, () => mine() !== undefined);
	const {subscribe} = derived(
		[asks, others, isMine, busy, failed],
		([$asks, $others, $mine, $busy, $failed]): DeviceLinkState => ({
			...($asks ? {asks: $asks} : {}),
			...($failed ? {failed: $failed} : {}),
			...(browser !== NOWHERE && !params.page() ? {noAddress: true} : {}),
			others: $others,
			mine: $mine,
			busy: $busy,
		}),
	);

	function refresh() {
		failed.set(false);
		others.set(otherPhrases(localStorage, othersKey).map(playerAddress));
	}

	/** Counts what was asked, so that an answer taken back stops a switch. */
	let asked = 0;
	/** Whether the player asked about is the browser's already, for want of one. */
	let takenIn = false;
	function ask(arrival: ReturnType<typeof takeArrival>) {
		asked++;
		takenIn = false;
		failed.set(false);
		brought = arrival?.kind === 'other' ? arrival.phrase : undefined;
		if (arrival?.kind === 'other') asks.set('switch');
		else if (arrival?.kind === 'broken') asks.set('broken');
		else asks.set(undefined);
	}

	/** Somebody plays here after all, with a wallet. */
	function askInstead(phrase: string) {
		ask({kind: 'other', phrase});
		takenIn = true;
	}

	/** The link of the player this browser has, who may not be who is connected. */
	function resume(arrival: ReturnType<typeof takeArrival>) {
		if (!params.byRequest || arrival?.kind !== 'same' || mine()) return;
		if (isTheirOwn(now())) ask({kind: 'other', phrase: arrival.phrase});
		else void back();
	}
	const back = () =>
		comeBack().catch((error) => console.warn('player not back', error));

	/** The answer is no, which holds at the next connection too. */
	function refuse() {
		// only them, and not once they are who plays in this page
		if (
			takenIn &&
			currentPhrase(localStorage, walletStorage) === brought &&
			!mine()
		) {
			try {
				setAside(localStorage, othersKey, walletStorage);
				params.forget();
			} catch (error) {
				console.error('the player refused was not set aside', error);
			}
		}
		ask(undefined);
	}

	async function become(phrase: string) {
		if (get(busy)) return;
		const answer = asked;
		switching.set(true);
		failed.set(false);
		await Promise.race([
			params.beforeSwitch?.(),
			new Promise((resolve) => setTimeout(resolve, LAST_WORDS_MS)),
		]).catch((error) => console.warn('left without the last sync', error));
		// the player may have changed their mind meanwhile, or acted
		if (answer !== asked || get(acting) || isPreparing())
			return switching.set(false);
		try {
			// written first: when the browser refuses it, nothing has changed
			switchPlayer(localStorage, othersKey, phrase, walletStorage);
			sessionStorage.setItem(SWITCHED, '1');
		} catch (error) {
			console.error('the player was not changed', error);
			switching.set(false);
			return failed.set(true);
		}
		connection.disconnect();
		browser.location.reload();
	}

	/** Who the page comes back as, once the connection knows, or nobody. */
	const restored = () =>
		new Promise<ReturnType<typeof now>>((resolve) => {
			let done = false;
			let stop: (() => void) | undefined;
			stop = connection.subscribe(($connection) => {
				if (done || ($connection.step === 'Idle' && $connection.loading))
					return;
				done = true;
				stop?.();
				resolve($connection);
			});
			// it answered as it was subscribed to, before there was a `stop`
			if (done) stop();
		});

	let coming: Promise<void> | undefined;
	async function bring() {
		const phrase = currentPhrase(localStorage, walletStorage);
		if (!phrase || isTheirOwn(await restored())) return;
		await autoAccount.connect();
		// Whoever the kept sign-in brings back is checked: the last page may have
		// been left in the middle of an action, by a player another one took the
		// place of since.
		if (isTheirOwn(now()) || !isAnother(now(), phrase)) return;
		connection.disconnect();
		await autoAccount.connect();
	}
	const comeBack = () =>
		(coming ??= bring().finally(() => (coming = undefined)));

	return {
		subscribe,
		refresh,
		comeBack,
		link() {
			const phrase = mine();
			const page = params.page();
			// another tab may have switched player since this one looked
			failed.set(!phrase || !page);
			return phrase && page && privateLink(page, phrase, params.query?.());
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
		dismiss: refuse,
		start() {
			const {arrived} = params;
			let stopped = false;
			// asked from here, not at construction: the server knows of no link
			ask(arrived);
			const switched = sessionStorage.getItem(SWITCHED) !== null;
			sessionStorage.removeItem(SWITCHED);
			void restored().then(($connection) => {
				if (stopped) return;
				const phrase = currentPhrase(localStorage, walletStorage);
				if (params.byRequest && arrived?.kind === 'same') resume(arrived);
				else if (isTheirOwn($connection)) {
					// somebody plays here after all, with a wallet
					if (arrived?.kind === 'new') askInstead(arrived.phrase);
				} else if (
					arrived?.kind === 'new' ||
					switched ||
					// a player whose place another tab gave away
					(phrase && isAnother($connection, phrase))
				)
					void back();
			});
			const stopArrivals = params.arrivals.onArrival(() => {
				// one still asked about is not who plays here
				refuse();
				const arrival = takeArrival(
					localStorage,
					params.arrivals,
					othersKey,
					walletStorage,
				);
				if (arrival?.kind === 'same')
					return void restored().then(() => {
						if (!stopped) resume(arrival);
					});
				if (arrival?.kind !== 'new') return ask(arrival);
				const {phrase} = arrival;
				// not before it is known who is here
				void restored().then(($connection) => {
					if (stopped) return;
					if (isTheirOwn($connection)) return askInstead(phrase);
					// taken in, but this page's wallet was made without it
					sessionStorage.setItem(SWITCHED, '1');
					connection.disconnect();
					browser.location.reload();
				});
			});
			return () => {
				stopped = true;
				stopArrivals();
			};
		},
	};
}
