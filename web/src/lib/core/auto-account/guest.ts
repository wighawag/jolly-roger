import {get} from 'svelte/store';
import {
	BURNER_WALLET_ICON_DATA_URI,
	createBurnerWalletProvider,
	type BurnerWalletManager,
} from '@etherkit/burner-wallet';
import type {
	UnderlyingEthereumProvider,
	WalletHandle,
} from '@etherplay/connect';
import {EthereumWalletProvider} from '@etherplay/wallet-connector-ethereum';
import type {ChainConnection} from '#lib/core/connection/types.js';

/**
 * A GUEST, in an app whose players sign in: an account this browser makes and
 * keeps, which is asked for by a button of the sign-in choice.
 *
 * Its wallet is the burner wallet's code, and not the burner wallet: it has a
 * name and a place in storage of its own, so that a dev build offering the
 * burner as well has two accounts, neither of which writes over the other.
 */
export const GUEST_WALLET = 'Guest';
/** Where the guest's words are kept in the browser's storage. */
export const GUEST_STORAGE = 'guest-wallet:';

export type GuestWallet = {
	/** For the app's connection alone: no other, a payment's say, hears of it. */
	handle: WalletHandle<UnderlyingEthereumProvider>;
	/** Its account, made when there is none yet. */
	address(): Promise<`0x${string}`>;
	/** Holds the player of those words, or none, whoever it held. */
	become(phrase: string | undefined): void;
	manager: BurnerWalletManager;
	cleanup(): void;
};

export function createGuestWallet(nodeURL: string): GuestWallet {
	const {provider, walletManager, cleanup} = createBurnerWalletProvider({
		nodeURL,
		storagePrefix: GUEST_STORAGE,
		accountCount: 1,
	});
	return {
		handle: {
			info: {
				uuid: GUEST_STORAGE,
				name: GUEST_WALLET,
				icon: BURNER_WALLET_ICON_DATA_URI,
				rdns: 'app.etherplay.guest-wallet',
				autoApproves: true,
			},
			walletProvider: new EthereumWalletProvider(
				provider as ConstructorParameters<typeof EthereumWalletProvider>[0],
			),
		},
		async address() {
			const [account] = (await provider.request({
				method: 'eth_requestAccounts',
			})) as `0x${string}`[];
			if (!account) throw new Error('the browser has no account of its own');
			return account;
		},
		become(phrase) {
			if ((walletManager.get().mnemonic ?? undefined) === phrase) return;
			if (phrase) walletManager.importMnemonic(phrase);
			else walletManager.clearAll();
		},
		manager: walletManager,
		cleanup,
	};
}

/** Whether a connection is on the wallet of that name. */
export function isOnWallet(
	$connection: object | undefined,
	name: string,
): boolean {
	const mechanism = (
		$connection as {mechanism?: {type?: string; name?: string}} | undefined
	)?.mechanism;
	return mechanism?.type === 'wallet' && mechanism.name === name;
}

/** Once who was here last is back, or is known not to be. */
export const restored = (connection: ChainConnection) =>
	new Promise<void>((resolve) => {
		let done = false;
		let stop: (() => void) | undefined;
		stop = connection.subscribe((state) => {
			if (done || (state.step === 'Idle' && state.loading)) return;
			done = true;
			stop?.();
			resolve();
		});
		// it answered as it was subscribed to, before there was a `stop`
		if (done) stop();
	});

/**
 * The connection, whose guest is never connected unless asked for.
 *
 * @etherplay/connect goes straight to the only wallet it knows, which is a
 * kindness to a player who has one, and here would make a guest of whoever has
 * none without a word. So the guest's does not count: with no other the choice
 * is opened, and with one other it is that one's, unless there is a guest to
 * choose beside it.
 *
 * AND A GUEST WHO GOES ON AS SOMEBODY ELSE LEAVES FIRST. A guest's sign-in is
 * kept, and a wallet's is not unless its player ticks a box, in which case the
 * connection leaves the one it has: a reload would bring back the guest in the
 * place of the player who signed in. Their key stays in the browser.
 */
export function withGuestAskedFor<C extends ChainConnection>(
	connection: C,
	/** Whether a guest is offered now. */
	offered: () => boolean,
): C {
	type Args = unknown[];
	const original = connection as unknown as {
		connect(...args: Args): Promise<void>;
		ensureConnected(...args: Args): Promise<unknown>;
		back(step: 'MechanismToChoose'): void;
		disconnect(): void;
	};
	const isObject = (arg: unknown): arg is {type?: string; name?: string} =>
		typeof arg === 'object' && arg !== null;
	const mechanismOf = (args: Args) =>
		args.find((arg) => isObject(arg) && 'type' in arg) as
			{type: string; name?: string} | undefined;
	/** Whether a call comes down to "a wallet", whichever there is. */
	const asksForAnyWallet = (args: Args) => {
		const mechanism = mechanismOf(args);
		if (mechanism) return mechanism.type === 'wallet' && !mechanism.name;
		const step = typeof args[0] === 'string' ? args[0] : connection.targetStep;
		return step === 'WalletConnected' || connection.walletOnly;
	};
	/** Whether it names how to connect, and not as the guest: a wallet by any name but theirs. */
	const namesAnother = (args: Args) => {
		const mechanism = mechanismOf(args) as
			{type: string; name?: string; address?: string} | undefined;
		if (!mechanism) return false;
		if (mechanism.type !== 'wallet' || mechanism.name)
			return mechanism.name !== GUEST_WALLET;
		// an account of whichever wallet is connected, theirs included
		return !mechanism.address;
	};
	/** Has the guest leave, who is connected, or about to be again. */
	const leaveGuest = async () => {
		const state = get(connection);
		if (state.step === 'Idle' && state.loading) await restored(connection);
		if (isOnWallet(get(connection), GUEST_WALLET)) original.disconnect();
	};
	const others = () =>
		get(connection).wallets.filter(({info}) => info.name !== GUEST_WALLET);

	return {
		...connection,
		async connect(...args: Args) {
			if (namesAnother(args)) await leaveGuest();
			// naming nobody, it asks for the choice
			else if (!mechanismOf(args) && isOnWallet(get(connection), GUEST_WALLET))
				original.disconnect();
			if (asksForAnyWallet(args)) {
				const before = get(connection);
				await restored(connection);
				// it was waiting for them, and they are back
				if (
					before.step === 'Idle' &&
					before.loading &&
					get(connection).step !== 'Idle'
				)
					return;
				const [first, ...rest] = others();
				if (!first) return original.back('MechanismToChoose');
				if (rest.length === 0 && !offered()) {
					const options = args.filter((arg) => arg !== mechanismOf(args));
					return original.connect(
						{...mechanismOf(args), type: 'wallet', name: first.info.name},
						options.find(isObject),
					);
				}
			}
			return original.connect(...args);
		},
		async ensureConnected(...args: Args) {
			if (namesAnother(args)) await leaveGuest();
			if (asksForAnyWallet(args)) {
				await restored(connection);
				if (get(connection).step === 'Idle') {
					const [first, ...rest] = others();
					// opened already, it is waited for rather than started again
					if (!first) original.back('MechanismToChoose');
					else if (rest.length === 0 && !offered()) {
						const mechanism = mechanismOf(args);
						return original.ensureConnected(
							typeof args[0] === 'string' ? args[0] : connection.targetStep,
							{...mechanism, type: 'wallet', name: first.info.name},
							args.find((arg) => isObject(arg) && arg !== mechanism),
						);
					}
				}
			}
			return original.ensureConnected(...args);
		},
	} as unknown as C;
}
