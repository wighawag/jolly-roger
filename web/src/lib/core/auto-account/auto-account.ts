import {derived, get, writable, type Readable} from 'svelte/store';
import type {PublicClient} from 'viem';
import type {ChainConnection} from '#lib/core/connection/types.js';
import {sameAddress} from '#lib/core/utils/ethereum/address.js';
import {connectionRefusal} from '#lib/core/connection/refusal.js';
import {isUserRejectionError} from '#lib/core/transaction/user-rejection.js';
import {GUEST_WALLET, isOnWallet, restored} from './guest.js';
import {
	AutoAccountError,
	createOptionalFund,
	fundAccount,
	type FundParams,
} from './fund.js';

/**
 * PLAYING WITHOUT A WALLET, on a chain whose money is worth nothing.
 *
 * A player's first action needs an account, and gas in it. Where money is real
 * both are the player's decisions, and the app asks. Here there is nothing to
 * decide: the account is a key this browser makes and keeps (the burner wallet,
 * which never prompts), and a faucet gives the gas.
 *
 * It is a whole account, not a key allowed to act for one: it pays stakes,
 * approves tokens and holds what it wins.
 *
 * PLAYERS WHO SIGN IN THEMSELVES are given no account, where the app says so
 * (`playersSignIn`, context/auto-account.ts): they choose how as they would
 * without any of this, and are then made ready like the others. The faucet may
 * refuse them without stopping them, for they can pay.
 *
 * A GUEST among them is a player who asked for an account of this browser's, by
 * a button of the sign-in choice (`guests`, ./guest.ts). They are made ready as
 * a player who was given theirs is, and the others as before.
 *
 * NO CALL SITE KNOWS. `withAutoAccount` puts this behind the connection's own
 * `ensureConnected()`, which every send in this app opens with, so an app is
 * written once, for players with a wallet and without.
 */
export type AutoAccountState = {
	/** What is under way: `ready` once this page may send. */
	step: 'idle' | 'account' | 'gas' | 'setup' | 'ready';
	/**
	 * What went wrong last, fit to be shown. With `ready`, it stops nobody: there
	 * was no more gas to be had, for a player who may send all the same.
	 */
	error?: string;
};

/** Playing as a guest, for the sign-in choice to offer. */
export type GuestOffer = {
	/** The guest's wallet, by name, which is no wallet to choose from a list. */
	readonly walletName: string;
	/**
	 * What to offer on this page now: nothing where the app offers no guest here;
	 * else whether this browser has one already, to go on as.
	 */
	offer(): {known: boolean} | undefined;
	/**
	 * Goes on as the guest of this browser, made if there is none, and gets them
	 * ready to send without waiting for a first action. What goes wrong is said by
	 * the connection or in the automatic account's store.
	 */
	play(): Promise<void>;
	/** While the guest connects, which says nothing and asks nothing. */
	connecting: Readable<boolean>;
};

export type AutoAccount = Readable<AutoAccountState> & {
	/** Whether players are given their account, or sign in with their own. */
	readonly givesAccount: boolean;
	/**
	 * Whether the one connected is a guest: an account of this browser's, in an app
	 * whose players sign in. What an app reads to ask them to sign in where a guest
	 * will not do.
	 */
	readonly isGuest: Readable<boolean>;
	/** There only where the app offers guests. */
	readonly guest?: GuestOffer;
	/** Connects the browser's account, and no more: nothing is asked of a faucet. */
	connect(): Promise<void>;
	/** Makes the player able to send; at once when they are. Throws an {@link AutoAccountError}. */
	ensure(): Promise<void>;
	/**
	 * For the balance check: gets more for an account that is short of `cost`.
	 * Does nothing for an account that is not this one.
	 */
	refill(address: `0x${string}` | undefined, cost: bigint): Promise<void>;
	/** Whether it is connecting now, so that the wallet's dialogs stay closed. */
	connecting: Readable<boolean>;
};

export type AutoAccountOptions = {
	/** The gas of one of the app's dearer transactions. */
	gasPerAction?: bigint;
	/** How many of them a player should hold the gas for. */
	actions?: bigint;
};

const GAS_PER_ACTION = 500_000n;
const ACTIONS = 20n;
/** The steps of connecting that wait for the player's answer. */
const UNDER_WAY: ReadonlySet<string> = new Set([
	'MechanismToChoose',
	'WalletToChoose',
	'WaitingForWalletConnection',
	'ChooseWalletAccount',
	'PopupLaunched',
	'WaitingForSignature',
]);
const NOT_READY = 'Your account could not be made ready. Try again.';

export function createAutoAccount(params: {
	connection: ChainConnection;
	publicClient: PublicClient;
	chainId: number;
	/** The faucet's API, resolved for this page. */
	faucetApi: () => string | undefined;
	/** The browser's own wallet: its name in the connection, and its account. */
	wallet: () => Promise<{name: string; address: `0x${string}`}>;
	/** Players sign in with an account of their own: `wallet` is the guest's, if any. */
	playersSignIn?: boolean;
	/** Where they may play as a guest too: what is offered now, as `GuestOffer.offer`. */
	guests?: {offer: GuestOffer['offer']};
	options?: AutoAccountOptions;
	/** What else this app's players need, once they have an account and gas. */
	setup?: () => Promise<void>;
	/**
	 * Hands back why there was no gas to be had, where that is not to stop the
	 * player, who is then made ready again at their next action.
	 */
	fund?: (params: FundParams) => Promise<AutoAccountError | void>;
}): AutoAccount {
	const {connection, publicClient, chainId, playersSignIn = false} = params;
	const {guests} = params;
	const isGuestNow = () =>
		!!guests && isOnWallet(get(connection), GUEST_WALLET);
	/** Only a player with an account of their own can go on without the faucet. */
	const fundTheirs = createOptionalFund();
	const {
		fund = (asked: FundParams) =>
			playersSignIn && !isGuestNow() ? fundTheirs(asked) : fundAccount(asked),
	} = params;
	const {gasPerAction = GAS_PER_ACTION, actions = ACTIONS} =
		params.options ?? {};
	/** `about`: whose account the error is about, where it is about one. */
	const state = writable<AutoAccountState & {about?: `0x${string}`}>({
		step: 'idle',
	});
	const {set} = state;
	const connecting = writable(false);

	const connected = () => {
		const $connection = get(connection);
		return connection.isTargetStepReached($connection)
			? $connection.account.address
			: undefined;
	};

	/**
	 * Whether the wallet has to be asked again before it can send. Not for a
	 * player who signed in, whose session stays as it is while a wallet sleeps.
	 */
	const asleep = () => {
		const $connection = get(connection);
		return (
			$connection.step === 'WalletConnected' &&
			$connection.wallet.status !== 'connected'
		);
	};

	function gas(address: `0x${string}`, enough: bigint, needed: bigint) {
		const faucetApi = params.faucetApi();
		if (!faucetApi) throw new AutoAccountError('There is no faucet here.');
		return {publicClient, chainId, address, faucetApi, enough, needed};
	}

	/**
	 * Once the connection is not in the middle of something: the return of whoever
	 * was here last as the page loads, which looks like nobody until then, or a
	 * wallet or a sign-in the player is answering. Naming the browser's wallet in
	 * such a moment would take the place of theirs.
	 */
	const settled = () =>
		new Promise<void>((resolve) => {
			let done = false;
			let stop: (() => void) | undefined;
			stop = connection.subscribe((state) => {
				if (done || (state.step === 'Idle' && state.loading)) return;
				if (UNDER_WAY.has(state.step)) return;
				done = true;
				resolve();
				stop?.();
			});
			// it answered as it was subscribed to, before there was a `stop`
			if (done) stop();
		});

	// one at a time, whoever asks: a page and its button may both
	let joining: Promise<`0x${string}`> | undefined;
	function join(): Promise<`0x${string}`> {
		return (joining ??= joinOnce().finally(() => (joining = undefined)));
	}

	async function joinOnce(): Promise<`0x${string}`> {
		if (playersSignIn) {
			// theirs to choose, or to go on with: as if none of this were here
			await connection.ensureConnected();
			const account = connected();
			if (!account) throw new AutoAccountError(NOT_READY);
			return account;
		}
		await settled();
		const ensureConnected = connection.ensureConnected as (
			step: typeof connection.targetStep,
			mechanism?: {type: 'wallet'; name: string; address: `0x${string}`},
			options?: {requestSignatureRightAway: boolean},
		) => Promise<unknown>;
		const {targetStep} = connection;
		const $connection = get(connection);
		const {name, address} = await params.wallet();
		if (connected()) {
			// Whoever is connected already is the player, a wallet of theirs included.
			// One that is locked, or on another account by now, is asked first: who
			// it comes back as is who will send.
			if (asleep()) await ensureConnected(targetStep);
		} else if (
			$connection.step === 'WalletConnected' &&
			!sameAddress($connection.account.address, address)
		) {
			// a wallet of the player's that has yet to sign in: theirs to go on
			// with, and theirs to be asked
			await ensureConnected(targetStep);
		} else {
			connecting.set(true);
			try {
				// named, with its account, or the connection would offer a choice
				const mechanism = {type: 'wallet', name, address} as const;
				// where the app signs in, at once, for nobody presses the button; and
				// never where it does not, or the player would be signed in all the same
				if (targetStep === 'SignedIn')
					await ensureConnected(targetStep, mechanism, {
						requestSignatureRightAway: true,
					});
				else await ensureConnected(targetStep, mechanism);
			} finally {
				connecting.set(false);
			}
		}
		const account = connected();
		if (!account) throw new AutoAccountError(NOT_READY);
		return account;
	}

	/** Who this page has made ready: another account is made ready in its turn. */
	let readied: `0x${string}` | undefined;
	/** Why they had no gas, when they went on without it. */
	let refused: AutoAccountError | undefined;
	let running: Promise<void> | undefined;
	const isReady = () => !!readied && sameAddress(connected(), readied);

	// `ready` is about an account, as is what went wrong with it: a player who
	// leaves, or becomes another, is not
	const {subscribe} = derived(
		[state, connection],
		([{about, ...$steps}]): AutoAccountState => {
			if ($steps.step === 'ready' && !isReady()) return {step: 'idle'};
			return about && !sameAddress(connected(), about)
				? {step: $steps.step}
				: $steps;
		},
	);
	/** What went wrong before is over. */
	const clearError = () =>
		state.update(($steps) => ($steps.error ? {step: $steps.step} : $steps));

	/**
	 * A sign-in that came to nothing is the connection's to say, and a no is the
	 * player's own: nothing went wrong with an account they were to be given.
	 */
	const isTheirs = (error: unknown) =>
		playersSignIn &&
		(!!connectionRefusal(error) || isUserRejectionError(error));
	const failed = (error: unknown, about?: `0x${string}`) => {
		const step = isReady() ? ('ready' as const) : ('idle' as const);
		if (isTheirs(error)) return {step};
		return {
			step,
			about,
			error: error instanceof AutoAccountError ? error.message : NOT_READY,
		};
	};

	/** Who is being made ready, once it is known. */
	let preparing: `0x${string}` | undefined;
	async function prepare() {
		preparing = undefined;
		// again when the player has become another account meanwhile, which must
		// not go on with what was done for the first
		for (;;) {
			set({step: 'account'});
			const address = (preparing = await join());
			const still = () => sameAddress(connected(), address);
			// made ready before, but for the gas
			const again = sameAddress(readied, address);
			let short: AutoAccountError | undefined;
			try {
				set({step: 'gas'});
				// twice today's price, or a price that rises leaves the player short
				const price = 2n * ((await publicClient.getGasPrice()) || 1n);
				const one = price * gasPerAction;
				short = (await fund(gas(address, one * actions, one))) || undefined;
				// as it was left, while there is still no gas
				if (params.setup && still() && !(again && short)) {
					set({step: 'setup'});
					await params.setup();
				}
			} catch (error) {
				// what went wrong for the first is nothing to the second
				if (still() || !connected()) throw error;
			}
			if (still()) {
				readied = address;
				refused = short;
				set(short ? {step: 'ready', error: short.message} : {step: 'ready'});
				return;
			}
			// about nobody by now, whoever it was
			preparing = undefined;
			if (!connected())
				throw new AutoAccountError('You were disconnected. Try again.');
		}
	}

	// one after the other: the second finds what the first got
	let refilling: Promise<void> = Promise.resolve();
	async function refillOnce(address: `0x${string}`, cost: bigint) {
		// while the player is made ready, the steps are that one's to say
		const say = (steps: Parameters<typeof set>[0]) => {
			if (!running) set(steps);
		};
		say({step: 'gas'});
		try {
			const short = await fund({
				...gas(address, cost, cost),
				refusal:
					'You do not have enough for this, and no more could be got for now.',
			});
			// told by the funds dialog, which is what comes next
			say(
				short ? failed(short, address) : {step: isReady() ? 'ready' : 'idle'},
			);
		} catch (error) {
			say(failed(error, address));
			throw error;
		}
	}

	function ensure() {
		// a wallet that has locked since may come back as another account
		if (isReady() && !asleep() && !refused) {
			clearError();
			return Promise.resolve();
		}
		return (running ??= prepare()
			.catch((error) => {
				set(failed(error, preparing));
				throw error;
			})
			.finally(() => (running = undefined)));
	}

	// one at a time: a button pressed twice
	let playing: Promise<void> | undefined;
	async function playAsGuest() {
		// a player who is still coming back is not to lose their place to a button
		// pressed before they were
		const wasHere = get(connection);
		await restored(connection);
		if (wasHere.step === 'Idle' && wasHere.loading && connected()) return;
		connecting.set(true);
		try {
			const {name, address} = await params.wallet();
			// `connect` and not `ensureConnected`, which leaves a choice that is open
			// to the player. What goes wrong is then the connection's to say.
			const connect = connection.connect as (
				mechanism: {type: 'wallet'; name: string; address: `0x${string}`},
				options?: {
					requestSignatureRightAway: boolean;
					doNotStoreLocally: boolean;
				},
			) => Promise<void>;
			const mechanism = {type: 'wallet', name, address} as const;
			// kept, as nobody was asked and nobody can be asked again
			if (connection.targetStep === 'SignedIn')
				await connect(mechanism, {
					requestSignatureRightAway: true,
					doNotStoreLocally: false,
				});
			else await connect(mechanism);
		} catch (error) {
			if (!running) set(failed(error));
			throw error;
		} finally {
			connecting.set(false);
		}
		// not waited for, nor thrown: the store says it, and an action asks again
		if (isGuestNow() && connected())
			void ensure().catch((error) => console.warn('guest not ready', error));
	}

	return {
		subscribe,
		givesAccount: !playersSignIn,
		isGuest: derived(connection, () => isGuestNow() && !!connected()),
		guest: guests && {
			walletName: GUEST_WALLET,
			offer: guests.offer,
			play: () =>
				(playing ??= playAsGuest().finally(() => (playing = undefined))),
			connecting: {subscribe: connecting.subscribe},
		},
		connecting: {subscribe: connecting.subscribe},
		async connect() {
			try {
				await join();
				clearError();
			} catch (error) {
				if (!running) set(failed(error));
				throw error;
			}
		},
		ensure,
		async refill(address, cost) {
			if (!address || !sameAddress(address, connected())) return;
			const mine = refilling.then(() => refillOnce(address, cost));
			refilling = mine.catch(() => {});
			await mine;
		},
	};
}

/** Whether a call names how to connect, which is then the caller's to decide. */
const namesMechanism = (args: readonly unknown[]) =>
	args.some((arg) => typeof arg === 'object' && arg !== null && 'type' in arg);

/**
 * The connection, with the automatic account behind it: `connect()` connects it
 * and `ensureConnected()` makes it able to send, neither with a dialog. A call
 * that names a wallet or a sign-in goes to the connection as it is, which is how
 * an app offers one beside it; so does a `connect()` where players sign in
 * themselves, which is the ordinary choice.
 */
export function withAutoAccount<C extends ChainConnection>(
	connection: C,
	autoAccount: Pick<AutoAccount, 'connect' | 'ensure' | 'givesAccount'>,
): C {
	const original = connection as unknown as {
		connect(...args: unknown[]): Promise<void>;
		ensureConnected(...args: unknown[]): Promise<unknown>;
	};
	return {
		...connection,
		async connect(...args: unknown[]) {
			if (namesMechanism(args) || !autoAccount.givesAccount)
				return original.connect(...args);
			// a button's click, which nobody awaits: what went wrong is in the
			// automatic account's store, and on the connection when it is the one
			await autoAccount
				.connect()
				.catch((error) => console.error('no automatic account', error));
		},
		async ensureConnected(...args: unknown[]) {
			if (!namesMechanism(args)) await autoAccount.ensure();
			return original.ensureConnected(...args);
		},
	} as unknown as C;
}
