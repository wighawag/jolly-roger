import {get} from 'svelte/store';
import type {PublicClient} from 'viem';
import type {
	ExecutorState,
	ExecutorStore,
} from '#lib/core/connection/executor.js';
import type {ChainConnection} from '#lib/core/connection/types.js';
import {
	AutoAccountError,
	createOptionalFund,
	fundAccount,
	type FundParams,
} from '#lib/core/auto-account/index.js';
import {claimViaApi} from '#lib/core/ui/faucet/faucet-actions.js';
import {isUserRejectionError} from '#lib/core/transaction/index.js';
import {
	justFundedOn,
	type JustFunded,
} from '#lib/core/transaction/just-funded.js';
import type {ChainWithBlockTime} from '#lib/core/connection/block-time.js';
import {isRegistered, type DelegationStore} from '#lib/onchain/delegation.js';
import {
	fetchDelegation,
	signsWithoutPrompt,
	submitRegistration,
	type DelegationSource,
} from './register-delegate.js';
import {registrationRequest, sameAddress} from './registration.js';

/**
 * THE BROWSER'S KEY, MADE READY WITHOUT A WORD, where players are given an
 * account (`PUBLIC_AUTO_ACCOUNT`, core/auto-account).
 *
 * What a player sends here mostly leaves from this browser's key, which needs
 * gas of its own and the account's say-so. Elsewhere both are the player's to
 * decide, and the top-up flow asks. Here they are done after the account's gas
 * and before the app's own `setup`, so that the check every send makes
 * (`delegationCheck`) finds nothing left to ask.
 *
 * TWO KINDS OF PLAYER.
 *
 * - The account the browser was given never prompts: the faucet fills it, and it
 *   registers the key itself, giving it its part in the same transaction. One
 *   claim for both, since a faucet serves one address of a house at a time.
 * - A player who signed in with an account of their own: that account is theirs
 *   and gets nothing. The faucet fills the KEY, which registers itself with
 *   their signature. Where there is none to be had, nothing is forced: the
 *   ordinary flow asks them, as it always did. A faucet that refuses is asked
 *   again at a later action, whose signature then waits for no reload.
 *
 * An app whose players sign in themselves (`playersSignIn`) has the second kind: a
 * burner wallet one of them picked is an account of theirs too. Only its guests
 * (`AUTO_ACCOUNT.guests`) are of the first.
 */
export type PlayKey = {
	/**
	 * `fundAccount`, for whichever of the two this player's gas goes to. Hands
	 * back a refusal that does not stop them.
	 */
	fund(params: FundParams): Promise<AutoAccountError | void>;
	/** Sees that the key may act for the account, and holds gas. */
	authorise(): Promise<void>;
	/**
	 * For the balance check: gets more for a sender that is short of `cost`. The
	 * key's comes from the account it was given with while that has some, and from
	 * the faucet after. A player's own account is theirs to fill.
	 */
	refill(address: `0x${string}` | undefined, cost: bigint): Promise<void>;
};

export type PlayKeyDeps = {
	delegation: DelegationStore;
	accountExecutor: ExecutorStore;
	signerExecutor: ExecutorStore;
};

export function createPlayKey(params: {
	connection: ChainConnection;
	publicClient: PublicClient;
	chain: ChainWithBlockTime & {id: number};
	faucetApi: () => string | undefined;
	/** No player was given their account, but for a guest. */
	playersSignIn?: boolean;
	/** Whether the one connected is a guest, where players sign in. */
	isGuest?: (state: object) => boolean;
	/** Built after this is, and there by the time a player acts. */
	deps: () => PlayKeyDeps;
	fundAccount?: typeof fundAccount;
	now?: () => number;
	claim?: typeof claimViaApi;
}): PlayKey {
	const {connection, publicClient, chain, faucetApi, deps} = params;
	const fund = params.fundAccount ?? fundAccount;
	/**
	 * A faucet that gives nothing ends nothing for a player with an account of
	 * their own: they can pay, and the ordinary flow asks them.
	 */
	const fundTheirs = createOptionalFund({fund, now: params.now});
	const claimIt = params.claim ?? claimViaApi;

	/** What the key should hold, from the last time a player was made ready. */
	let enough = 0n;
	let needed = 0n;
	let justFunded: JustFunded | undefined;
	const claim: typeof claimViaApi = async (request) => {
		const hash = await claimIt(request);
		justFunded = justFundedOn(chain);
		return hash;
	};

	const balanceOf = (address: `0x${string}`) =>
		publicClient.getBalance({address});
	/** Half of it is still a good many actions, and not worth a transaction. */
	const isLow = (held: bigint) => held < enough / 2n;

	/**
	 * Who plays, all read at one moment: what is sent for them must not mix two
	 * players when they change meanwhile.
	 */
	function player() {
		const $connection = get(connection);
		const key = get(deps().signerExecutor);
		if ($connection.step !== 'SignedIn' || key.status !== 'ready')
			return undefined;
		const owner = $connection.account.address;
		return {
			owner,
			key,
			account: get(deps().accountExecutor),
			/** The account the browser was given, and not one of the player's. */
			given: params.playersSignIn
				? !!params.isGuest?.($connection)
				: signsWithoutPrompt($connection),
			still: () => {
				const now = get(connection);
				return (
					now.step === 'SignedIn' && sameAddress(now.account.address, owner)
				);
			},
		};
	}
	type Player = NonNullable<ReturnType<typeof player>>;

	async function register(
		who: Player,
		from: ExecutorState,
		request: Parameters<typeof submitRegistration>[0]['request'],
	): Promise<boolean> {
		if (from.status !== 'ready') return false;
		const {delegation} = deps();
		const result = await submitRegistration({
			registry: delegation.registry,
			client: from.client,
			publicClient,
			account: from.account,
			request,
			justFunded,
			wanted: who.still,
		});
		if (result.status !== 'registered') {
			console.warn('the key was not registered', result);
			return false;
		}
		// what a send checks first reads this store
		await delegation.update();
		return true;
	}

	/** Registers the key from the account it was given with, and gives it `value`. */
	const share = (who: Player, value: bigint) =>
		register(
			who,
			who.account,
			registrationRequest({
				owner: who.owner,
				delegate: who.key.address,
				value,
			}),
		);

	/** Never more than it needs: what else the account holds is there to be staked. */
	const shareOf = (held: bigint, wants: bigint) =>
		held / 2n < wants ? held / 2n : wants;

	async function refillOnce(address: `0x${string}`, cost: bigint) {
		const who = player();
		const api = faucetApi();
		if (!who || !api) return;
		const isKey = sameAddress(address, who.key.address);
		if (!isKey && !(who.given && sameAddress(address, who.owner))) return;
		const wants = cost > enough ? cost : enough;
		if (isKey && who.given) {
			const [state, held, keyHeld] = await Promise.all([
				deps().delegation.update(),
				balanceOf(who.owner),
				balanceOf(address),
			]);
			// what was asked for before this has come meanwhile
			if (keyHeld >= cost) return;
			const value = shareOf(held, wants);
			// only for a key that is registered: a registration is not a refill's to make
			if (
				keyHeld + value >= cost &&
				isRegistered(state) &&
				(await share(who, value))
			)
				return;
		}
		await (who.given ? fund : fundTheirs)({
			publicClient,
			chainId: chain.id,
			faucetApi: api,
			address,
			// the key's next few too, or each action would ask
			enough: isKey ? wants : cost,
			needed: cost,
			refusal:
				'You do not have enough for this, and no more could be got for now.',
			claim,
		});
	}
	// one after the other: the second finds what the first got
	let refilling: Promise<void> = Promise.resolve();

	return {
		async fund(asked) {
			enough = asked.enough;
			needed = asked.needed;
			const who = player();
			if (!who) return fund({...asked, claim});
			const [state, keyHeld] = await Promise.all([
				deps().delegation.update(),
				balanceOf(who.key.address),
			]);
			// Whoever can play already is never stopped by a faucet, though the
			// account be empty: they may have staked all of it.
			const plays = isRegistered(state) && keyHeld >= needed;
			if (!who.given)
				return fundTheirs({
					...asked,
					address: who.key.address,
					needed: plays ? 0n : needed,
					claim,
				});
			// enough for the two of them when the key is to be given its part
			const parts = isLow(keyHeld) ? 2n : 1n;
			await fund({
				...asked,
				enough: parts * enough,
				needed: plays ? 0n : parts * needed,
				claim,
			});
		},

		async authorise() {
			const who = player();
			if (!who) return;
			const {delegation} = deps();
			const state = await delegation.update();
			const registered = isRegistered(state);
			// Taken back by the player, which is theirs to undo: the ordinary flow
			// asks them.
			if (state.step === 'Loaded' && state.withdrawn) return;

			if (who.given) {
				const failed = () =>
					new AutoAccountError(
						'This browser could not be made ready to play. Try again.',
					);
				// not known, which is no reason to send a transaction
				if (state.step !== 'Loaded') throw failed();
				const [held, keyHeld] = await Promise.all([
					balanceOf(who.owner),
					balanceOf(who.key.address),
				]);
				if (registered && !isLow(keyHeld)) return;
				// nothing to share, and it can still play
				if (registered && held < 2n * needed) return;
				const value = isLow(keyHeld) ? shareOf(held, enough) : 0n;
				// one that plays already goes on, whatever came of giving it more
				if (!(await share(who, value)) && !registered) throw failed();
				return;
			}

			if (registered || state.step !== 'Loaded') return;
			// it could not send its registration, so a signature would be for nothing
			if ((await balanceOf(who.key.address)) < needed) return;
			let credential;
			try {
				credential = await fetchDelegation({
					connection: connection as unknown as DelegationSource,
					target: {
						chainId: delegation.registry.chainId,
						contract: delegation.registry.address,
					},
					delegate: who.key.address,
				});
			} catch (error) {
				// a no is an answer, and ends what they were doing
				if (isUserRejectionError(error)) throw error;
				console.warn('no permission at hand: the player is asked', error);
				return;
			}
			if (!who.still()) return;
			// refused by the contract, say: the ordinary flow has the remedy
			await register(
				who,
				who.key,
				registrationRequest({
					owner: who.owner,
					delegate: who.key.address,
					value: 0n,
					credential,
				}),
			);
		},

		async refill(address, cost) {
			if (!address) return;
			const mine = refilling.then(() => refillOnce(address, cost));
			refilling = mine.catch(() => {});
			await mine;
		},
	};
}

/**
 * The connection, keeping the sign-in of the account it was given: a player who
 * was asked nothing is not asked again at each visit, nor their data shut to
 * them until they are (core/connection/sign-in-choice, whose choice for a wallet
 * of the player's own stays theirs). It is the call that names the browser's
 * wallet and signs at once that is meant, and no other.
 */
export function keepingGivenAccount<C extends ChainConnection>(
	connection: C,
): C {
	const original = connection as unknown as {
		ensureConnected(...args: unknown[]): Promise<unknown>;
	};
	return {
		...connection,
		ensureConnected(...args: unknown[]) {
			const options = args[2] as
				{requestSignatureRightAway?: boolean} | undefined;
			return original.ensureConnected(
				...(options?.requestSignatureRightAway
					? [args[0], args[1], {...options, doNotStoreLocally: false}]
					: args),
			);
		},
	} as unknown as C;
}
