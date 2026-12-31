import {derived, get, writable, type Readable} from 'svelte/store';
import type {PublicClient} from 'viem';
import type {ChainConnection} from '#lib/core/connection/types.js';
import {sameAddress} from '#lib/core/utils/ethereum/address.js';
import {AutoAccountError, fundAccount, type FundParams} from './fund.js';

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
 * NO CALL SITE KNOWS. `withAutoAccount` puts this behind the connection's own
 * `ensureConnected()`, which every send in this app opens with, so an app is
 * written once, for players with a wallet and without.
 */
export type AutoAccountState = {
	/** What is under way: `ready` once this page may send. */
	step: 'idle' | 'account' | 'gas' | 'setup' | 'ready';
	/** What stopped the last attempt, fit to be shown. */
	error?: string;
};

export type AutoAccount = Readable<AutoAccountState> & {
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
	options?: AutoAccountOptions;
	/** What else this app's players need, once they have an account and gas. */
	setup?: () => Promise<void>;
	fund?: (params: FundParams) => Promise<void>;
}): AutoAccount {
	const {connection, publicClient, chainId, fund = fundAccount} = params;
	const {gasPerAction = GAS_PER_ACTION, actions = ACTIONS} =
		params.options ?? {};
	const state = writable<AutoAccountState>({step: 'idle'});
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
	let running: Promise<void> | undefined;
	const isReady = () => !!readied && sameAddress(connected(), readied);

	// `ready` is about an account: a player who leaves, or becomes another, is not
	const {subscribe} = derived(
		[state, connection],
		([$steps]): AutoAccountState =>
			$steps.step === 'ready' && !isReady()
				? {...$steps, step: 'idle'}
				: $steps,
	);
	/** What went wrong before is over. */
	const clearError = () =>
		state.update(($steps) => ($steps.error ? {step: $steps.step} : $steps));

	const failed = (error: unknown) => ({
		step: isReady() ? ('ready' as const) : ('idle' as const),
		error: error instanceof AutoAccountError ? error.message : NOT_READY,
	});

	async function prepare() {
		// again when the player has become another account meanwhile, which must
		// not go on with what was done for the first
		for (;;) {
			set({step: 'account'});
			const address = await join();
			const still = () => sameAddress(connected(), address);
			try {
				set({step: 'gas'});
				// twice today's price, or a price that rises leaves the player short
				const price = 2n * ((await publicClient.getGasPrice()) || 1n);
				const one = price * gasPerAction;
				await fund(gas(address, one * actions, one));
				if (params.setup && still()) {
					set({step: 'setup'});
					await params.setup();
				}
			} catch (error) {
				// what went wrong for the first is nothing to the second
				if (still() || !connected()) throw error;
			}
			if (still()) {
				readied = address;
				set({step: 'ready'});
				return;
			}
			if (!connected())
				throw new AutoAccountError('You were disconnected. Try again.');
		}
	}

	// one after the other: the second finds what the first got
	let refilling: Promise<void> = Promise.resolve();
	async function refillOnce(address: `0x${string}`, cost: bigint) {
		// while the player is made ready, the steps are that one's to say
		const say = (state: AutoAccountState) => {
			if (!running) set(state);
		};
		say({step: 'gas'});
		try {
			await fund({
				...gas(address, cost, cost),
				refusal:
					'You do not have enough for this, and no more could be got for now.',
			});
			say({step: isReady() ? 'ready' : 'idle'});
		} catch (error) {
			say(failed(error));
			throw error;
		}
	}

	return {
		subscribe,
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
		ensure() {
			// a wallet that has locked since may come back as another account
			if (isReady() && !asleep()) {
				clearError();
				return Promise.resolve();
			}
			return (running ??= prepare()
				.catch((error) => {
					set(failed(error));
					throw error;
				})
				.finally(() => (running = undefined)));
		},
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
 * an app offers one beside it.
 */
export function withAutoAccount<C extends ChainConnection>(
	connection: C,
	autoAccount: Pick<AutoAccount, 'connect' | 'ensure'>,
): C {
	const original = connection as unknown as {
		connect(...args: unknown[]): Promise<void>;
		ensureConnected(...args: unknown[]): Promise<unknown>;
	};
	return {
		...connection,
		async connect(...args: unknown[]) {
			if (namesMechanism(args)) return original.connect(...args);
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
