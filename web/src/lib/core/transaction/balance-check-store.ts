import {writable, get} from 'svelte/store';
import {
	askOnceFunded,
	justFundedPause,
	mayBeForWantOfFunds,
	mayBeUnseen,
	type JustFunded,
} from './just-funded';
import type {BalanceStore} from '#lib/core/connection/balance.js';
import type {GasFeeStore, GasPrice} from '#lib/core/connection/gasFee.js';
import type {
	Abi,
	PublicClient,
	ContractFunctionName,
	ContractFunctionArgs,
	WriteContractParameters,
	SendTransactionParameters,
} from 'viem';
import {InsufficientFundsError} from './InsufficientFundsError';
import {sameAddress} from '#lib/core/utils/ethereum/address.js';
import type {Chain, Account} from 'viem';

export type BalanceCheckState =
	| {step: 'idle'}
	| {step: 'estimating'}
	| {
			step: 'insufficient';
			balanceStore: BalanceStore;
			/** The account that is short, so the UI can name it and target remedies. */
			sender: `0x${string}` | undefined;
			estimatedCost: bigint;
			onContinue: () => void;
			onDismiss: () => void;
			// Faucet tracking
			faucetClaimedAt?: number;
			preFaucetBalance?: bigint;
			isWaitingForBalanceUpdate: boolean;
	  };

export type GasSpeed = 'slow' | 'average' | 'fast';

/** How old a gas price may be before a transaction refreshes it (ms). */
export const MAX_GAS_PRICE_AGE_MS = 30_000;

export interface EnsureCanAffordOptions {
	gasSpeed?: GasSpeed;
	forceUpdate?: boolean;
	/**
	 * Balance of the account that will actually pay.
	 *
	 * Required, and per call rather than fixed at construction, because there is
	 * no longer one account that sends everything: a transaction from the local
	 * signer must be measured against the signer's gas, one from the user's
	 * account against theirs. Checking a single global balance was the bug this
	 * replaces - it would clear a transaction the sender could not afford, and
	 * pop the insufficient-funds modal about an account that was not paying.
	 */
	balance: BalanceStore;
	/**
	 * Address of that account.
	 *
	 * Carried alongside the balance so the modal can name WHO is short, and
	 * decide which remedies apply. The faucet funds one specific account, so
	 * offering it for a shortfall on a different one is worse than offering
	 * nothing: it appears to work, changes a balance nobody was waiting on, and
	 * the transaction fails anyway.
	 */
	sender: `0x${string}` | undefined;
	/**
	 * That account was just funded (the faucet, a stipend: `justFundedOn`): a node
	 * that finds it short may only be behind, and is asked again for a while
	 * before the modal is shown. See `./just-funded.ts`.
	 */
	justFunded?: JustFunded;
}

export function createBalanceCheckStore({
	publicClient,
	gasFee,
	refill,
}: {
	publicClient: PublicClient;
	gasFee: GasFeeStore;
	/**
	 * Gets more for an account that is short, before anybody is told: what an
	 * account given to the player has in place of the funds dialog, which is about
	 * money they were never asked for (core/auto-account). What it throws ends the
	 * send. An account it does nothing for, or one still short after it, gets the
	 * dialog.
	 */
	refill?: (sender: `0x${string}` | undefined, cost: bigint) => Promise<void>;
}) {
	const {subscribe, set, update} = writable<BalanceCheckState>({step: 'idle'});

	let pollingInterval: NodeJS.Timeout | undefined;

	function stopPolling() {
		if (pollingInterval) {
			clearInterval(pollingInterval);
			pollingInterval = undefined;
		}
	}

	function startPolling(balanceStore: BalanceStore, preFaucetBalance: bigint) {
		stopPolling();

		pollingInterval = setInterval(() => {
			const currentBalance = get(balanceStore);
			if (currentBalance.step === 'Loaded') {
				if (currentBalance.value !== preFaucetBalance) {
					stopPolling();
					update((state) => {
						if (state.step === 'insufficient') {
							return {
								...state,
								isWaitingForBalanceUpdate: false,
								preFaucetBalance: undefined,
								faucetClaimedAt: undefined,
							};
						}
						return state;
					});
				}
			}
		}, 1000);

		setTimeout(() => {
			stopPolling();
			update((state) => {
				if (state.step === 'insufficient') {
					return {
						...state,
						isWaitingForBalanceUpdate: false,
						preFaucetBalance: undefined,
						faucetClaimedAt: undefined,
					};
				}
				return state;
			});
		}, 30000);
	}

	// Said in a dialog of its own ("Preparing Transaction"), which a player whose
	// account is refilled without a word has no use for: it only flashes.
	const startEstimating = () => set({step: refill ? 'idle' : 'estimating'});

	const showInsufficientFunds = (data: {
		balanceStore: BalanceStore;
		sender: `0x${string}` | undefined;
		estimatedCost: bigint;
		onContinue: () => void;
		onDismiss: () => void;
	}) =>
		set({
			step: 'insufficient',
			balanceStore: data.balanceStore,
			sender: data.sender,
			estimatedCost: data.estimatedCost,
			onContinue: data.onContinue,
			onDismiss: data.onDismiss,
			isWaitingForBalanceUpdate: false,
		});

	const close = () => {
		stopPolling();
		set({step: 'idle'});
	};

	/**
	 * An account has been funded: if it is the one blocking a transaction, start
	 * watching for the money to land and offer to continue once it does.
	 *
	 * Named for the effect rather than for the faucet, because there are several
	 * remedies that produce it. A faucet claim funds the authenticated account or
	 * a payer on the payment rail; a top-up funds the local signer through that
	 * rail. The modal treats them identically from here on, and calling this
	 * `markFaucetClaimed` from the top-up path would describe the wrong one.
	 *
	 * TAKES THE ADDRESS THAT WAS FUNDED, and decides for itself whether that is
	 * the account it is waiting on. Callers used to decide, by comparing against
	 * the authenticated account's executor, which quietly assumed the only two
	 * payers were that account and the local signer. A third one exists now (a
	 * wallet on the payment rail), and under that comparison funding it never
	 * counted: the modal went on waiting for a change to an account nobody had
	 * touched, having just sent the money to the account that was actually short.
	 * The rule is not "was this the executor", it is "was this the account THIS
	 * check is blocked on", and only this store knows that.
	 *
	 * The pre-funding balance is read here too, from the store being watched,
	 * rather than passed in. A caller reading its own idea of the balance is how
	 * the account's balance came to be sampled for a claim made on the signer's
	 * behalf, which is a figure the poller can never see move.
	 *
	 * A no-op unless a transaction is actually blocked on that account, so callers
	 * do not have to check first.
	 */
	const markFundingRequested = (fundedAddress: `0x${string}` | undefined) => {
		update((state) => {
			if (state.step !== 'insufficient') return state;
			if (!sameAddress(fundedAddress, state.sender)) return state;

			const current = get(state.balanceStore);
			const preFaucetBalance = current.step === 'Loaded' ? current.value : 0n;

			startPolling(state.balanceStore, preFaucetBalance);
			return {
				...state,
				faucetClaimedAt: Date.now(),
				preFaucetBalance,
				isWaitingForBalanceUpdate: true,
			};
		});
	};

	// Returns the fee PRICE pair (maxFeePerGas/maxPriorityFeePerGas) for a speed.
	// Distinct from `gasEstimate` below, which is the gas AMOUNT from eth_call.
	//
	// Not-yet-loaded is routine rather than broken, so it is waited on rather than
	// thrown at. The gas poller is gated on being able to read the chain (see
	// `chainFetchGate` in lib/context), so a transaction started from a
	// disconnected page resumes in the same tick the gate opens, with the first
	// fetch still in flight: sending from a cold start would otherwise go through
	// the whole connection flow and then die on "Gas fee not loaded", a race the
	// user can neither see nor retry their way out of. This mirrors what
	// `checkBalanceAndShowModal` already does for the balance.
	//
	// A loaded value that is OLD is refreshed too. The poller runs every ten
	// minutes, so without this a page opened just after a local deploy priced
	// every transaction for ten minutes at the deploy's tips: rocketh deploys
	// with a ~99 gwei tip, the 20-block fee history averaged that to ~60 gwei,
	// and every transaction was budgeted (and charged) 60 times what the chain
	// asked: for a 4M gas call, ~0.24 ETH where 0.004 was right. A local signer
	// topped up for a few actions ran dry after one. A failed refresh keeps
	// the cached value rather than failing the send: an old price beats none.
	async function getGasPrice(speed: GasSpeed): Promise<GasPrice> {
		let gasFeeValue = get(gasFee);
		const fetchedAt = get(gasFee.status).lastSuccessfulFetch;
		const stale =
			fetchedAt === undefined || Date.now() - fetchedAt > MAX_GAS_PRICE_AGE_MS;
		if (gasFeeValue.step !== 'Loaded' || stale) {
			const refreshed = await gasFee.update();
			if (refreshed.step === 'Loaded') gasFeeValue = refreshed;
		}
		if (gasFeeValue.step !== 'Loaded') {
			// Waiting is not pretending: if the chain still will not price gas, the
			// transaction stops, in words rather than as an internal state name.
			throw new Error(
				'Could not read the current gas price from the chain. Check the connection and try again.',
			);
		}
		return gasFeeValue[speed];
	}

	async function checkBalanceAndShowModal(
		balance: BalanceStore,
		sender: `0x${string}` | undefined,
		estimatedCost: bigint,
		justFunded?: JustFunded,
	): Promise<void> {
		// A FRESH READ, every time, and the value it returns rather than the store
		// read back afterwards. This used to peek with `get()`, update only when
		// that said Unloaded, then peek again. On a store nothing else subscribes
		// to (an embedded world's signer: no navbar shows it) each `get()` is a
		// whole subscribe-and-leave, which starts a fetch and then resets the store,
		// so the first peek saw a leftover Loaded, skipped the update, and the
		// second saw the reset: every send after the first failed with "Could not
		// load balance". A send is also exactly when a stale balance is wrong.
		let currentBalance = await balance.update();
		// BOUNDED by the time since it was funded
		while (
			mayBeUnseen(justFunded) &&
			currentBalance.step === 'Loaded' &&
			currentBalance.value < estimatedCost
		) {
			await justFundedPause();
			currentBalance = await balance.update();
		}
		if (currentBalance.step !== 'Loaded') {
			throw new Error('Could not load balance');
		}
		if (refill && currentBalance.value < estimatedCost) {
			await refill(sender, estimatedCost);
			currentBalance = await balance.update();
			if (currentBalance.step !== 'Loaded') {
				throw new Error('Could not load balance');
			}
		}

		if (currentBalance.value >= estimatedCost) {
			close();
			return;
		}

		return new Promise((resolve, reject) => {
			showInsufficientFunds({
				balanceStore: balance,
				sender,
				estimatedCost,
				onContinue: () => {
					close();
					resolve();
				},
				onDismiss: () => {
					close();
					const currentBal = get(balance);
					const balValue = currentBal.step === 'Loaded' ? currentBal.value : 0n;
					reject(new InsufficientFundsError(balValue, estimatedCost));
				},
			});
		});
	}

	async function ensureCanAfford<
		const TAbi extends Abi | readonly unknown[],
		TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
		TArgs extends ContractFunctionArgs<
			TAbi,
			'nonpayable' | 'payable',
			TFunctionName
		>,
		TChain extends Chain | undefined,
		TAccount extends Account | undefined,
		TChainOverride extends Chain | undefined = undefined,
	>(
		options: {
			contract: Omit<
				WriteContractParameters<
					TAbi,
					TFunctionName,
					TArgs,
					TChain,
					TAccount,
					TChainOverride
				>,
				'chain'
			> & {chain?: TChainOverride | null};
		},
		config: EnsureCanAffordOptions,
	): Promise<
		Omit<
			WriteContractParameters<
				TAbi,
				TFunctionName,
				TArgs,
				TChain,
				TAccount,
				TChainOverride
			>,
			'chain'
		> & {chain?: TChainOverride | null}
	>;

	async function ensureCanAfford<
		TChain extends Chain | undefined,
		TAccount extends Account | undefined,
		TChainOverride extends Chain | undefined = undefined,
	>(
		options: {
			transaction: Omit<
				SendTransactionParameters<TChain, TAccount, TChainOverride>,
				'chain'
			> & {chain?: TChainOverride | null};
		},
		config: EnsureCanAffordOptions,
	): Promise<
		Omit<
			SendTransactionParameters<TChain, TAccount, TChainOverride>,
			'chain'
		> & {chain?: TChainOverride | null}
	>;

	async function ensureCanAfford(
		options: any,
		config: EnsureCanAffordOptions,
	): Promise<any> {
		const {
			gasSpeed = 'fast',
			forceUpdate = false,
			balance,
			sender,
			justFunded,
		} = config;

		startEstimating();

		try {
			if (forceUpdate) {
				await Promise.all([balance.update(), gasFee.update()]);
			}

			const {maxFeePerGas, maxPriorityFeePerGas} = await getGasPrice(gasSpeed);

			const value: bigint =
				('contract' in options
					? options.contract.value
					: options.transaction.value) ?? 0n;
			const estimate = (): Promise<bigint> => {
				if ('contract' in options) {
					const contract = options.contract;
					return publicClient.estimateContractGas({
						address: contract.address,
						abi: contract.abi,
						functionName: contract.functionName,
						args: contract.args,
						account: contract.account,
						value: contract.value,
					});
				}
				const transaction = options.transaction;
				return publicClient.estimateGas({
					to: transaction.to,
					data: transaction.data,
					value: transaction.value,
					account: transaction.account,
				});
			};

			let gasEstimate: bigint;
			try {
				gasEstimate = await askOnceFunded(justFunded, estimate);
			} catch (error) {
				// THE SAME SHORTFALL, FOUND ONE STEP EARLIER. geth (a LAN box's
				// chain) checks the sender's balance while estimating, and refuses
				// the estimate itself for an account that cannot cover the value;
				// hardhat estimates anyway. Unhandled, an empty player creating a
				// match was told "not enough funds" with no "Get ETH" in sight. So
				// the dialog is shown for at least the value plus a plain
				// transfer's gas, and once that much is there the estimate is asked
				// again; the check below then covers the real gas.
				if (!mayBeForWantOfFunds(error)) throw error;
				await checkBalanceAndShowModal(
					balance,
					sender,
					value + maxFeePerGas * 21_000n,
				);
				startEstimating();
				gasEstimate = await estimate();
			}

			// Worst-case cost uses maxFeePerGas (the ceiling actually charged).
			const gasCost = gasEstimate * maxFeePerGas;
			const estimatedCost = gasCost + value;

			await checkBalanceAndShowModal(
				balance,
				sender,
				estimatedCost,
				justFunded,
			);

			// Set BOTH fee fields: on chains (and fresh local nodes) that enforce a
			// minimum priority fee, sending only maxFeePerGas lets the node/viem
			// pick a default maxPriorityFeePerGas that can exceed a low maxFeePerGas
			// ("maxFeePerGas cannot be less than maxPriorityFeePerGas").
			if ('contract' in options) {
				return {
					...options.contract,
					gas: gasEstimate,
					maxFeePerGas,
					maxPriorityFeePerGas,
				};
			} else {
				return {
					...options.transaction,
					gas: gasEstimate,
					maxFeePerGas,
					maxPriorityFeePerGas,
				};
			}
		} catch (error) {
			close();
			throw error;
		}
	}

	return {
		subscribe,
		startEstimating,
		showInsufficientFunds,
		close,
		markFundingRequested,
		ensureCanAfford,
	};
}

export type BalanceCheckStore = ReturnType<typeof createBalanceCheckStore>;
