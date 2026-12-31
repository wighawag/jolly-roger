import {describe, it, expect, vi} from 'vitest';
import {get, writable, type Writable} from 'svelte/store';
import {
	ConnectionFailure,
	delegationMessage,
	findSavedDelegation,
	type SavedDelegation,
} from '@etherplay/connect';
import {
	createTopUpFlow,
	DEFAULT_TOP_UP_CEILING,
	formatAmount,
	maxTopUp,
	REGISTRATION_GAS,
	TOP_UP_GAS,
	spendableBalance,
	topUpCeiling,
	type TopUpFlowDeps,
} from '#lib/ui/credits/top-up-flow.js';
import type {CreditsConfig} from '#lib/core/connection/credits.js';
import {type ConfirmationState} from '#lib/core/ui/confirm/confirmation.js';
import {makeConfirmation} from '../../core/ui/confirm/make-confirmation';

const SIGNER = '0x00000000000000000000000000000000000000aA' as const;
const PAYER = '0x00000000000000000000000000000000000000bB' as const;
const OWNER = '0x00000000000000000000000000000000000000dD' as const;
const SAVED_SIGNATURE = `0x${'ab'.repeat(65)}` as const;
const LIVE_SIGNATURE = `0x${'cd'.repeat(65)}` as const;
const ORIGIN = 'https://greetings.test';
/**
 * The contract this app delegates at, and the chain it is on.
 *
 * The PAIR, everywhere: it is what the credential is bound to (both are inside
 * the signed bytes), so the fixture uses one value for the chain read, the
 * stored record and the write.
 */
const REGISTRY = '0x00000000000000000000000000000000000000eE' as const;
const CHAIN_ID = 31337;

/** The one permission this app declares at connect time; see context/index. */
const DECLARED = {
	type: 'delegation',
	required: false,
	chainId: CHAIN_ID,
	contract: REGISTRY,
} as const;

/**
 * What a wallet host answers about that declaration.
 *
 * ONE OUTCOME PER DECLARED ENTRY, ON EVERY HOSTED MECHANISM. Until
 * @etherplay/connect-core 0.5.0 that held for email and quietly failed for
 * OAuth: `permissions` was dropped from the callback URL, so the popup came
 * back as a new document that had parsed no request at all. A Google sign-in
 * therefore produced an account with no credential AND no outcome explaining
 * it, which is precisely the "nobody asked" versus "you declined" ambiguity the
 * outcomes exist to remove - and it looked implemented, because the same app
 * asking for the same thing by email worked.
 *
 * So a hosted fixture here carries outcomes. One that carries none no longer
 * stands for "a social sign-in", it stands for an app that declared nothing.
 */
const grantedDelegation = (deadline = 0) => ({
	request: DECLARED,
	granted: true,
	deadline,
});

const refusedDelegation = (
	reason: 'denied' | 'unsupported' | 'sign-on-demand',
) => ({request: DECLARED, granted: false, reason});

const GWEI = 1_000_000_000n;
const ETH = 10n ** 18n;
/** 21000 gas at 1 gwei, doubled: the reserve carries a safety multiplier
 * because the WALLET picks the fee, not us. */
const TRANSFER_COST = 21_000n * GWEI * 2n;
/** What the flow keeps back for a top-up: the signer's account may be new. */
const TOP_UP_COST = TOP_UP_GAS * GWEI * 2n;
/** The same reserve for a registration, which is a contract call. */
const REGISTRATION_COST = REGISTRATION_GAS * GWEI * 2n;

const CREDITS: CreditsConfig = {
	creditUnit: GWEI * 100_000n, // 0.0001 ETH per credit
	creditsPerTopUp: 100, // 0.01 ETH per top-up
};

describe('spendableBalance: keeping back the gas of sending', () => {
	it('subtracts the cost of the transfer itself', () => {
		expect(spendableBalance({balance: ETH, maxFeePerGas: GWEI})).toBe(
			ETH - TRANSFER_COST,
		);
	});

	it('reports nothing spendable when the balance cannot even cover gas', () => {
		// Not a negative number: the caller's question is how much can be sent.
		expect(spendableBalance({balance: 1n, maxFeePerGas: GWEI})).toBe(0n);
		expect(spendableBalance({balance: TRANSFER_COST, maxFeePerGas: GWEI})).toBe(
			0n,
		);
	});

	it('prices a caller-supplied gas limit, for a game whose top-up is a contract call', () => {
		expect(
			spendableBalance({balance: ETH, maxFeePerGas: GWEI, gas: 100_000n}),
		).toBe(ETH - 100_000n * GWEI * 2n);
	});
});

describe('topUpCeiling: what one top-up is worth', () => {
	it('is the configured price of a top-up when the chain prices actions', () => {
		expect(topUpCeiling(CREDITS)).toBe(CREDITS.creditUnit * 100n);
	});

	it('falls back to a constant when there is no unit to price anything in', () => {
		expect(topUpCeiling(undefined)).toBe(DEFAULT_TOP_UP_CEILING);
	});
});

describe('maxTopUp: what this payer will actually send', () => {
	it('sends the full price when the payer can afford it', () => {
		expect(maxTopUp({balance: ETH, maxFeePerGas: GWEI, credits: CREDITS})).toBe(
			topUpCeiling(CREDITS),
		);
	});

	it('sends what is left after gas when the payer holds less than the price', () => {
		// The case a faucet lands in: the payer holds exactly what it was given,
		// and sending the full price would be sending more than it has.
		const balance = topUpCeiling(CREDITS);
		const value = maxTopUp({balance, maxFeePerGas: GWEI, credits: CREDITS});
		expect(value).toBe(balance - TRANSFER_COST);
		expect(value).toBeLessThan(topUpCeiling(CREDITS));
	});

	it('sends nothing when the payer cannot cover the transfer', () => {
		expect(
			maxTopUp({balance: TRANSFER_COST, maxFeePerGas: GWEI, credits: CREDITS}),
		).toBe(0n);
	});
});

describe('formatAmount', () => {
	it('rounds down, so a displayed figure never overstates what is sent', () => {
		expect(formatAmount(ETH - TRANSFER_COST, 18)).toBe('0.999958');
	});
});

type DepsParams = {
	payerBalance: bigint;
	credits?: CreditsConfig;
	/** What the AUTHENTICATED account holds, for the "pay from your account" method. */
	accountBalance?: bigint;
	/** Whether the account has a wallet and can therefore send. */
	ownerCanSend?: boolean;
	/** Whether this browser's own key (the signer) can send. Defaults to yes. */
	signerCanSend?: boolean;
	/** What the signer holds on chain, as the app's client reads it. */
	signerChainBalance?: bigint;
	/** Whether the account's own wallet is on hand to sign a message. */
	ownerHasWallet?: boolean;
	/** The signature the connection carries for this contract, if any. */
	savedDelegationSignature?: `0x${string}`;
	/** Its deadline, in unix seconds. Zero, the default, means no expiry. */
	savedDeadline?: number;
	/** Who the stored credential is FOR. Defaults to this browser's signer. */
	savedDelegate?: `0x${string}`;
	/**
	 * The answer to every permission the app asked for at connect time.
	 *
	 * Undefined means the app declared nothing, NOT "a hosted sign-in that lost
	 * the request": since @etherplay/connect-core 0.5.0 every hosted mechanism
	 * answers, OAuth included. See {@link grantedDelegation}.
	 */
	permissions?: unknown[];
	/**
	 * The credential a fresh sign-in hands over, when the user takes the
	 * re-authorise remedy. Undefined means signing in again produced nothing,
	 * which lands them back on the same step.
	 */
	credentialAfterSignIn?: `0x${string}`;
	/**
	 * The outcomes that come back with it. Defaults to the ones the first
	 * sign-in reported, so a test that does not care says nothing; a test taking
	 * the remedy sets it, because a sign-in where the user answered differently
	 * is the whole reason the remedy exists.
	 */
	permissionsAfterSignIn?: unknown[];
	/** Whether the chain says this signer may act for the account. */
	allowed?: boolean;
	withdrawn?: boolean;
	/** How many wallets the payment connection can see. */
	walletsAvailable?: number;
	/** Which account the payment connection lands on. */
	payer?: `0x${string}`;
	/**
	 * The accounts each wallet will actually act as right now.
	 *
	 * Not the same as who the connection is connected AS: a wallet exposing one
	 * account at a time (Rabby) leaves the two disagreeing the moment the user
	 * switches. Undefined means "whatever it is connected as", i.e. agreement.
	 */
	ownerWalletAccounts?: readonly `0x${string}`[];
	payerWalletAccounts?: readonly `0x${string}`[];
	/**
	 * The account the wallet made ACTIVE, which the library records alongside a
	 * fresh `accounts` list. It means "the active one moved", never "the others
	 * are gone".
	 */
	ownerWalletActive?: `0x${string}`;
	payerWalletActive?: `0x${string}`;
	/** What the faucet's transaction turns out to have sent. */
	dispensed?: bigint;
	/** Balance the payer reads as once the claim has gone through. */
	setBalanceOnClaim?: bigint;
	/** The name the wallet announces. */
	walletName?: string;
	/** Its `info.autoApproves`, which decides the consent wording. */
	autoApproves?: boolean;
};

function deps(params: DepsParams) {
	const sendTransaction = vi.fn(async () => '0xhash');
	const accountSendTransaction = vi.fn(async () => '0xhash');
	// Typed arguments, so a test can read back WHICH entry point was called and
	// with what: an untyped vi.fn() records calls as an empty tuple.
	type WriteCall = {
		functionName: string;
		args: unknown[];
		value: bigint;
	};
	const paymentWriteContract = vi.fn(async (_args: WriteCall) => '0xhash');
	const accountWriteContract = vi.fn(async (_args: WriteCall) => '0xhash');
	const signerWriteContract = vi.fn(async (_args: WriteCall) => '0xhash');
	const signMessage = vi.fn(
		async (_message: string, _address: string) => LIVE_SIGNATURE,
	);
	const markFundingRequested = vi.fn();
	const signerBalanceUpdate = vi.fn();
	const delegationUpdate = vi.fn();
	let payerBalance = params.payerBalance;
	let accountBalance = params.accountBalance ?? 0n;
	const ownerCanSend = params.ownerCanSend ?? true;
	const payerAddress = params.payer ?? PAYER;
	const wallets = new Array(params.walletsAvailable ?? 1).fill({
		info: {name: 'Test Wallet'},
	});
	const {confirmation} = makeConfirmation();

	// The payment connection is a STORE as well as an API: the flow watches it so
	// it can follow a wallet that switches account under an open modal. Its
	// `wallets` list is also what says whether "pay with another wallet" is on
	// offer at all.
	const payerWallet = {
		accounts: params.payerWalletAccounts ?? [payerAddress],
		accountChanged: params.payerWalletActive,
	};
	const paymentConnection = Object.assign(
		writable<unknown>({step: 'Idle', wallets}),
		{
			ensureConnected: vi.fn(async () => {
				const state = {
					step: 'WalletConnected',
					account: {address: payerAddress},
					wallet: payerWallet,
					wallets,
				};
				paymentConnection.set(state);
				return state;
			}),
			disconnect: vi.fn(async () => {
				paymentConnection.set({step: 'Idle', wallets});
			}),
			// Adopting an account the wallet switched to. The library exposes this
			// but does NOT call it itself unless `useCurrentAccount` is set.
			connectToAddress: vi.fn(async (address: `0x${string}`) => {
				paymentConnection.set({
					step: 'WalletConnected',
					account: {address},
					wallets,
				});
			}),
		},
	);

	/**
	 * The signed-in account, as the connection reports it.
	 *
	 * Built from a signature rather than hardcoded, because signing in AGAIN is
	 * how a hosted account gets a fresh credential: the same shape comes back
	 * with a different record in it. See `credentialAfterSignIn`.
	 */
	const signedInState = (
		signature: `0x${string}` | undefined,
		permissions: unknown[] | undefined = params.permissions,
	) => ({
		step: 'SignedIn',
		mechanism: {type: 'wallet', name: params.walletName ?? 'Test Wallet'},
		account: {
			address: OWNER,
			signer: {address: SIGNER, origin: ORIGIN},
			// A LIST, one entry per (chainId, contract) the app asked for and the
			// wallet granted. There is no such thing as "the" delegation.
			savedDelegations: signature
				? [
						{
							chainId: CHAIN_ID,
							contract: REGISTRY,
							delegate: params.savedDelegate ?? SIGNER,
							deadline: params.savedDeadline ?? 0,
							signature,
						},
					]
				: [],
			permissions,
		},
		// A wallet on the connection is what lets the owner be asked for a live
		// signature. A hosted account has none.
		wallet:
			(params.ownerHasWallet ?? true)
				? {
						provider: {signMessage},
						// What @etherplay/connect stamps from the chosen handle.
						info: {
							uuid: 'test-wallet',
							name: params.walletName ?? 'Test Wallet',
							icon: '',
							rdns: 'test.wallet',
							...(params.autoApproves === undefined
								? {}
								: {autoApproves: params.autoApproves}),
						},
						accounts: params.ownerWalletAccounts ?? [OWNER],
						accountChanged: params.ownerWalletActive,
					}
				: undefined,
	});

	/**
	 * The library's `getDelegation`, with the behaviour that matters here.
	 *
	 * TWO SOURCES, ONE SHAPE, which is the whole reason the app calls this
	 * instead of reading `savedDelegations`: a wallet owner is asked to sign now
	 * (so the wallet mock is still what the prompt assertions watch), and a
	 * hosted account hands back what it minted at sign-in, or throws, since it
	 * cannot sign after the fact.
	 *
	 * The BYTES are deliberately not asserted anywhere in this file any more.
	 * They are consensus between the Solidity, the library's builder and the
	 * vectors the two are pinned against, all of which live in
	 * @etherplay/delegation; a message this fixture built itself would only ever
	 * agree with itself. What is worth pinning here is the TARGET the app asks
	 * about, which is the app's own decision and the thing that can silently be
	 * wrong.
	 */
	const getDelegation = vi.fn(
		async (target: {
			chainId: number;
			contract: `0x${string}`;
			deadline?: number;
		}) => {
			if (params.ownerHasWallet ?? true) {
				const deadline = target.deadline ?? 0;
				const signature = await signMessage(
					delegationMessage({
						delegate: SIGNER,
						contract: target.contract,
						chainId: target.chainId,
						deadline,
					}),
					OWNER,
				);
				return {
					chainId: target.chainId,
					contract: target.contract,
					delegate: SIGNER,
					deadline,
					signature,
				};
			}
			const account = (
				get(connection) as {
					account?: {savedDelegations?: SavedDelegation[]};
				}
			).account;
			const saved = findSavedDelegation(account?.savedDelegations, target);
			if (!saved) {
				throw new Error(
					`no delegation credential for contract ${target.contract} on chain ${target.chainId}; sign in again to request one`,
				);
			}
			return saved;
		},
	);

	// A store AND the methods the flow drives on it. `disconnect` really does
	// drop the session in the library (it deletes the stored origin account),
	// which is why the flow tells the user so.
	const connection = Object.assign(
		writable<unknown>(signedInState(params.savedDelegationSignature)),
		{
			getDelegation,
			disconnect: vi.fn(() => {
				connection.set({step: 'Idle'});
			}),
			ensureConnected: vi.fn(async () => {
				const state = signedInState(
					params.credentialAfterSignIn ?? params.savedDelegationSignature,
					params.permissionsAfterSignIn ?? params.permissions,
				);
				connection.set(state);
				return state;
			}),
		},
	);

	const delegationValue = () => ({
		step: 'Loaded' as const,
		allowed: params.allowed ?? true,
		withdrawn: params.withdrawn ?? false,
	});

	const flowDeps = {
		connection,
		delegation: Object.assign(writable(delegationValue()), {
			update: vi.fn(async () => {
				delegationUpdate();
				return delegationValue();
			}),
			// The registration writes to the contract the delegation state was read
			// from, which the store carries. Nothing here has to know what the app
			// called it.
			registry: {chainId: CHAIN_ID, address: REGISTRY, abi: []},
		}),
		payment: {
			connection: paymentConnection,
			walletClient: {
				sendTransaction,
				writeContract: paymentWriteContract,
			},
			publicClient: {
				getBalance: vi.fn(async () => payerBalance),
				estimateFeesPerGas: vi.fn(async () => ({maxFeePerGas: GWEI})),
				getGasPrice: vi.fn(async () => GWEI),
				waitForTransactionReceipt: vi.fn(async () => ({status: 'success'})),
			},
		},
		signerBalance: Object.assign(writable({step: 'Loaded', value: 7n}), {
			update: signerBalanceUpdate,
		}),
		credits: params.credits,
		// Both a store and a `.get()`: the flow reads it synchronously, while
		// claimFaucet reads it with svelte's `get`. The real one is both. No
		// contracts on it: the flow only takes the chain's currency from here now,
		// so this fixture no longer has to impersonate a particular app.
		deployments: Object.assign(
			writable({
				chain: {id: 31337, nativeCurrency: {decimals: 18, symbol: 'ETH'}},
			}),
			{
				get: () => ({
					chain: {id: 31337, nativeCurrency: {decimals: 18, symbol: 'ETH'}},
				}),
			},
		),
		accountExecutor: writable(
			ownerCanSend
				? {
						status: 'ready',
						address: OWNER,
						account: OWNER,
						client: {
							sendTransaction: accountSendTransaction,
							writeContract: accountWriteContract,
						},
					}
				: {status: 'cannot-send'},
		),
		signerExecutor: writable(
			(params.signerCanSend ?? true)
				? {
						status: 'ready',
						address: SIGNER,
						account: SIGNER,
						client: {writeContract: signerWriteContract},
					}
				: {status: 'cannot-send'},
		),
		accountBalance: Object.assign(writable({step: 'Loaded', value: 0n}), {
			update: vi.fn(),
		}),
		// The APP's client, which is what the account route reads and waits on.
		publicClient: {
			// By address, because the signer is read through this client too when the
			// faucet funds it: it is this app's key, on this app's chain.
			getBalance: vi.fn(async ({address}: {address: `0x${string}`}) =>
				address.toLowerCase() === SIGNER.toLowerCase()
					? (params.signerChainBalance ?? 0n)
					: accountBalance,
			),

			estimateFeesPerGas: vi.fn(async () => ({maxFeePerGas: GWEI})),
			getGasPrice: vi.fn(async () => GWEI),
			waitForTransactionReceipt: vi.fn(async () => ({status: 'success'})),
			// What the faucet's own transaction turns out to have sent. Reading it is
			// the last thing a claim does, so it is also where a chain that has
			// already caught up starts saying so.
			getTransaction: vi.fn(async () => {
				if (params.setBalanceOnClaim !== undefined) {
					payerBalance = params.setBalanceOnClaim;
				}
				return {value: params.dispensed ?? 0n};
			}),
		},
		balanceCheck: {markFundingRequested},
		// The real one: it is pure, and a run that asks a question the test cannot
		// answer would hang rather than fail.
		confirmation,
		signerGrant: GRANT,
	} as unknown as TopUpFlowDeps;

	return {
		flowDeps,
		confirmation,
		/** The question on screen, if any. */
		asking: () =>
			get(confirmation) as Extract<ConfirmationState, {step: 'asking'}>,
		sendTransaction,
		accountSendTransaction,
		paymentWriteContract,
		accountWriteContract,
		signerWriteContract,
		signMessage,
		getDelegation,
		markFundingRequested,
		setPayerBalance: (value: bigint) => {
			payerBalance = value;
		},
		setAccountBalance: (value: bigint) => {
			accountBalance = value;
		},
	};
}

const CONFIG = {faucetLink: 'http://faucet.test', hasFaucet: true};

/**
 * What the app's key is for, and what a caller is paying for.
 *
 * Deliberately NOT this template's own words. The flow used to decide both of
 * these for itself, from `registering`, which is how the greeting demo's copy
 * ended up in front of every descendant's users; a fixture that reused the
 * template's phrasing could not tell the difference between the caller's words
 * being rendered and a default being rendered.
 */
const GRANT = {action: 'feed the cat'} as const;
const PURPOSE = {
	headline: 'Buy a tin of food',
	explanation: 'This buys one tin, which the cat then eats.',
} as const;

describe('createTopUpFlow: what the payment is for', () => {
	/**
	 * THE BUG THIS GROUP EXISTS FOR.
	 *
	 * The dialog decided what it was for by branching on `registering`, a flag
	 * that means "this payment also authorises the browser". That is one
	 * caller's PURPOSE being read off a fact about the transaction, and it left
	 * a descendant taking a payment for a third reason (selling an avatar) with
	 * no way to say so - so it wrote a second chooser dialog that duplicated the
	 * method list to get a different title and one different line.
	 *
	 * The rule now: the caller says what the payment is for, the flow says what
	 * the transaction does, and neither answers for the other.
	 */
	it('shows the caller’s words, not one it picked for itself', async () => {
		const {flowDeps} = deps({payerBalance: ETH, accountBalance: ETH});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);

		expect(get(flow).purpose).toEqual(PURPOSE);
	});

	it('keeps the caller’s words even when it turns out to be a registration', async () => {
		// THE HEART OF IT. Whether this payment also authorises the browser is read
		// off the chain, so ANY caller's run can turn out to be a registration: a
		// user who pressed "Top up" with an unregistered signer is still topping
		// up. The flow adds what the transaction does; it does not overwrite what
		// the user asked for, which is what the old two-way title branch did.
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: ETH,
			allowed: false,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);

		const state = get(flow);
		expect(state.registering).toBe(true);
		expect(state.purpose).toEqual(PURPOSE);
	});

	it('offers the two purposes this template’s own callers pay for', async () => {
		// Ready-made because both need something a call site has no reason to hold:
		// the chain's credits configuration, and the app's grant. A descendant
		// paying for something else passes its own instead.
		const {flowDeps} = deps({payerBalance: ETH, credits: CREDITS});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		// Composed with `topUpActionLabel`, rather than a third copy of the same
		// decision: with credits configured, a top-up is called "Get credits".
		expect(flow.purposes.topUp.headline).toBe('Get credits');
		expect(flow.purposes.authorise.explanation).toContain(GRANT.action);
	});

	it('takes the consent list from the app, not from the caller', async () => {
		// The other half of the same split, and the reason the consent copy is NOT
		// carried in the purpose: the signature step is reachable from any caller's
		// run, so a list that only the registration caller supplied would be
		// missing exactly when someone is being asked to sign.
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: ETH,
			allowed: false,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);

		const {consent} = get(flow);
		expect(consent[0]).toContain(GRANT.action);
		expect(consent.join(' ')).not.toMatch(/greeting/i);
	});
});

describe('createTopUpFlow: who can pay', () => {
	it('offers both methods when the account can cover it and a wallet is present', async () => {
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);

		const state = get(flow);
		expect(state.phase).toBe('choosing');
		expect(state.methods.map((m) => [m.id, m.available])).toEqual([
			['account', true],
			['wallet', true],
		]);
	});

	it('rules out paying from an account that cannot cover it', async () => {
		// Not eyeballed: the same fee reserve the transfer itself is sized with, so
		// an account holding exactly the gas of sending can send nothing.
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: TOP_UP_COST,
			credits: CREDITS,
		});
		// No faucet: with one, the account is offered anyway (below).
		const flow = createTopUpFlow(flowDeps, {...CONFIG, hasFaucet: false});

		await flow.start(PURPOSE);

		const account = get(flow).methods.find((m) => m.id === 'account');
		expect(account?.available).toBe(false);
		expect(account?.unavailableReason).toContain('does not hold enough');
	});

	it('offers an account that cannot cover it when the faucet can fund it, and goes to the faucet', async () => {
		// A fresh burner on a LAN box: an empty account and no other wallet.
		// Refusing the account left it nothing to choose.
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: 0n,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);

		const account = get(flow).methods.find((m) => m.id === 'account');
		expect(account?.available).toBe(true);
		await flow.choose('account');
		expect(get(flow).phase).toBe('empty');
	});

	it('rules out paying from an account with no wallet at all', async () => {
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: ETH,
			ownerCanSend: false,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);

		const account = get(flow).methods.find((m) => m.id === 'account');
		expect(account?.available).toBe(false);
		expect(account?.unavailableReason).toContain('no wallet');
	});

	it('rules out another wallet when this browser has none to connect', async () => {
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: ETH,
			walletsAvailable: 0,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);

		const wallet = get(flow).methods.find((m) => m.id === 'wallet');
		expect(wallet?.available).toBe(false);
	});

	it('asks even when only one method can be used', async () => {
		// It looks like a step that decides nothing, and skipping it was a mistake:
		// this screen is the only place that says WHY money is being asked for at
		// all. Going straight to an amount is a price with no reason attached.
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: 0n, // the account cannot pay, so there is one way left
			credits: CREDITS,
		});
		// No faucet, or the empty account would be a way to pay too.
		const flow = createTopUpFlow(flowDeps, {...CONFIG, hasFaucet: false});

		await flow.start(PURPOSE);

		expect(get(flow).phase).toBe('choosing');
		expect(get(flow).method).toBeUndefined();
		// And the one that cannot be used is still listed, with its reason: the
		// other half of the same explanation.
		expect(get(flow).methods).toHaveLength(2);
		expect(
			get(flow).methods.find((m) => m.id === 'account')?.unavailableReason,
		).toBeTruthy();
	});

	it('explains itself when NOTHING can pay, rather than showing a dead button', async () => {
		// A hosted account meeting a browser with no wallet, on a chain with no
		// faucet: it cannot send, and there is no wallet to pay with. Real and
		// reachable, not a bug. (With a faucet, see "the faucet" below.)
		const {flowDeps} = deps({
			payerBalance: 0n,
			accountBalance: 0n,
			ownerCanSend: false,
			ownerHasWallet: false,
			savedDelegationSignature: SAVED_SIGNATURE,
			permissions: [grantedDelegation()],
			walletsAvailable: 0,
			allowed: false,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, {...CONFIG, hasFaucet: false});

		await flow.start(PURPOSE);

		const state = get(flow);
		expect(state.phase).toBe('unavailable');
		expect(state.open).toBe(true);
		expect(state.explanation).toContain('no way to pay');
	});

	it('closes the signature route once the account has withdrawn this signer', async () => {
		// The withdrawn flag is per delegate: cleared only by an owner-sent
		// registerDelegate, so paying with another wallet could only produce a
		// revert for the signer that was withdrawn.
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: ETH,
			allowed: false,
			withdrawn: true,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);

		const wallet = get(flow).methods.find((m) => m.id === 'wallet');
		expect(wallet?.available).toBe(false);
		expect(wallet?.unavailableReason).toContain('withdrew');
		expect(get(flow).methods.find((m) => m.id === 'account')?.available).toBe(
			true,
		);
	});
});

describe('createTopUpFlow: which step the payer lands on', () => {
	it('opens ready to send, at the price of a top-up, when the payer has funds', async () => {
		const {flowDeps} = deps({payerBalance: ETH, credits: CREDITS});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		const state = get(flow);
		expect(state.phase).toBe('ready');
		expect(state.payer).toBe(PAYER);
		expect(state.value).toBe(topUpCeiling(CREDITS));
		expect(state.creditsText).toBe('100');
	});

	it('offers the faucet instead when the payer cannot send anything', async () => {
		// The whole reason the flow exists: on a local chain the account chosen in
		// the wallet is routinely empty, and the old UI answered that with a
		// disabled button and a shortfall message.
		const {flowDeps} = deps({payerBalance: 0n, credits: CREDITS});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).phase).toBe('empty');
		expect(get(flow).payer).toBe(PAYER);
	});

	it('treats dust that cannot cover gas as empty, not as a tiny top-up', async () => {
		const {flowDeps} = deps({payerBalance: TOP_UP_COST, credits: CREDITS});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).phase).toBe('empty');
	});

	it('keeps back the gas of creating the signer, which its first top-up does', async () => {
		// Since Ethereum's Glamsterdam upgrade a transfer to an account that does
		// not exist costs about 205,000 gas: all but a transfer's 21,000 would be
		// an amount this payer cannot send.
		const payerBalance = topUpCeiling(CREDITS);
		const {flowDeps} = deps({payerBalance, credits: CREDITS});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).value).toBe(payerBalance - TOP_UP_COST);
	});

	it('says nothing about credits when the chain does not price actions', async () => {
		const {flowDeps} = deps({payerBalance: ETH});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).creditsText).toBeUndefined();
		expect(get(flow).value).toBe(DEFAULT_TOP_UP_CEILING);
	});
});

describe('createTopUpFlow: sending', () => {
	it('sends the whole top-up from the payer to the signer', async () => {
		const {flowDeps, sendTransaction} = deps({
			payerBalance: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.confirm();

		expect(sendTransaction).toHaveBeenCalledWith({
			account: PAYER,
			to: SIGNER,
			value: topUpCeiling(CREDITS),
			// The rail's client is tracked, so the payment names itself for the
			// transaction list. See ui/credits/get-credits.
			metadata: {type: 'unknown', name: 'topUp', data: []},
		});
		// Closed again, because what the user opened it for is done.
		expect(get(flow).phase).toBe('idle');
	});

	it('sends from the account itself when that is the method chosen', async () => {
		// One transaction, one wallet prompt, no second connection.
		const {flowDeps, accountSendTransaction, sendTransaction} = deps({
			payerBalance: ETH,
			accountBalance: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('account');
		expect(get(flow).payer).toBe(OWNER);
		await flow.confirm();

		expect(accountSendTransaction).toHaveBeenCalled();
		expect(sendTransaction).not.toHaveBeenCalled();
		expect(get(flow).phase).toBe('idle');
	});

	it('tells the balance check WHICH account the money went to, so a blocked transaction can resume', async () => {
		// This is what makes "Send -> no funds -> top up -> continue" one flow
		// rather than two: the transaction waiting on the signer is resumed by
		// watching that account's balance change.
		//
		// It says the SIGNER rather than a balance the signer had a moment ago. The
		// balance form asserted that anything blocked was blocked on the signer,
		// which a payment rail makes untrue - the blocked transaction can be one the
		// payer was sending, and the check would then have watched the wrong
		// account. Naming the funded account lets it answer that itself.
		const {flowDeps, markFundingRequested} = deps({
			payerBalance: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.confirm();

		expect(markFundingRequested).toHaveBeenCalledWith(SIGNER);
	});

	it('does not send, and does not close, when signed out', async () => {
		const {flowDeps, sendTransaction} = deps({
			payerBalance: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);
		await flow.start(PURPOSE);
		await flow.choose('wallet');
		// Signing out between opening the modal and confirming: the signer address
		// it would have sent to no longer exists.
		(flowDeps.connection as unknown as {set: (v: unknown) => void}).set({
			step: 'WalletConnected',
		});

		await flow.confirm();

		expect(sendTransaction).not.toHaveBeenCalled();
		expect(get(flow).error).toContain('Signed out');
	});
});

describe('createTopUpFlow: the first top-up is the registration', () => {
	/** Nothing is registered yet, which is where every new signer starts. */
	const unregistered = (extra: Partial<DepsParams> = {}) =>
		deps({
			payerBalance: ETH,
			accountBalance: ETH,
			credits: CREDITS,
			allowed: false,
			...extra,
		});

	it('registers and funds in ONE transaction when the account pays', async () => {
		const {flowDeps, accountWriteContract, accountSendTransaction} =
			unregistered();
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		expect(get(flow).registering).toBe(true);
		await flow.choose('account');
		expect(get(flow).route).toBe('direct');
		await flow.confirm();

		// The owner sends, so sending IS the proof and no signature exists.
		expect(accountWriteContract).toHaveBeenCalledTimes(1);
		const call = accountWriteContract.mock.calls[0][0];
		expect(call.functionName).toBe('registerDelegate');
		// payee is the delegate, never the zero address: Payments.forward reverts
		// on value with a zero payee.
		expect(call.args).toEqual([SIGNER, SIGNER]);
		expect(call.value).toBeGreaterThan(0n);
		// Not a separate transfer alongside it: that is the point of `payee`.
		expect(accountSendTransaction).not.toHaveBeenCalled();
	});

	it('keeps back a contract call worth of gas, not a transfer worth', async () => {
		const {flowDeps} = unregistered({accountBalance: topUpCeiling(CREDITS)});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('account');

		expect(get(flow).value).toBe(topUpCeiling(CREDITS) - REGISTRATION_COST);
	});

	it('uses the pre-generated credential when the connection carries one', async () => {
		// Detected by the credential BEING there for THIS contract, not by
		// inferring an account type.
		const {flowDeps, paymentWriteContract, signMessage} = unregistered({
			savedDelegationSignature: SAVED_SIGNATURE,
			savedDeadline: 1893456000,
			permissions: [grantedDelegation(1893456000)],
			ownerCanSend: false,
			ownerHasWallet: false,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		expect(get(flow).route).toBe('pre-signed');

		await flow.confirm();

		// Nothing to prompt: no consent step, no signature request.
		expect(signMessage).not.toHaveBeenCalled();
		const call = paymentWriteContract.mock.calls[0][0];
		expect(call.functionName).toBe('registerDelegateViaSignature');
		// The deadline that was SIGNED travels with the signature: the contract
		// cannot know it otherwise, and a wrong one recovers a different address.
		expect(call.args).toEqual([OWNER, SIGNER, 1893456000n, SAVED_SIGNATURE]);
	});

	it('ignores a credential minted for a DIFFERENT contract', async () => {
		// The contract's own address is inside the signed bytes, so a credential
		// for another contract is worth nothing here. Submitting it would spend the
		// user's money on a transaction that cannot succeed.
		const {flowDeps} = unregistered({
			savedDelegationSignature: SAVED_SIGNATURE,
			// The host says it granted the pair, and the record below says something
			// else - which is the one case `credentialState` calls impossible-looking
			// and answers anyway: there is nothing to submit either way.
			permissions: [grantedDelegation()],
			ownerCanSend: false,
			ownerHasWallet: false,
		});
		// Move the stored record to another contract, leaving the read (and so the
		// write) pointed where it was.
		const account = (
			get(flowDeps.connection) as unknown as {
				account: {savedDelegations: {contract: string}[]};
			}
		).account;
		account.savedDelegations[0].contract =
			'0x00000000000000000000000000000000000000ff';
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		// Nothing to submit and nobody to ask, so the remedy is a fresh sign-in.
		expect(get(flow).phase).toBe('re-authorise');
		expect(get(flow).route).toBe('re-authorise');
	});

	it('sends a hosted account back to sign in when it was DENIED, and says so', async () => {
		// A denial has to be REPORTED, not merely reflected in a missing
		// credential: "you declined" and "nobody asked" call for different
		// sentences, and an absent record says neither.
		const {flowDeps} = unregistered({
			ownerCanSend: false,
			ownerHasWallet: false,
			permissions: [refusedDelegation('denied')],
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).phase).toBe('re-authorise');
		expect(get(flow).explanation).toContain('declined');
	});

	it('registers a hosted account that signed in through SOCIAL login', async () => {
		// THE PATH @etherplay/connect-core 0.5.0 RESTORES, and the one that had no
		// test of its own. `permissions` was being dropped from the OAuth callback
		// URL, so signing in with Google came back with an empty `savedDelegations`
		// and no outcomes, and this flow read that as "this app never asked" and
		// sent the user to sign in again - which mints nothing, because the request
		// would be dropped a second time. The same account signing in by email got
		// here, which is why it survived: the feature looked implemented.
		//
		// Nothing in the app changed to fix it and nothing here is social-specific,
		// which is the point: what arrives is an account carrying a granted outcome
		// and the record it was granted, and the app cannot tell which hosted
		// mechanism produced it. The assertion is that this shape registers.
		const {flowDeps, paymentWriteContract, signMessage} = unregistered({
			savedDelegationSignature: SAVED_SIGNATURE,
			savedDeadline: 1893456000,
			permissions: [grantedDelegation(1893456000)],
			// A hosted account: no wallet to send with, and none to sign with either.
			ownerCanSend: false,
			ownerHasWallet: false,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		// NOT `re-authorise`, which is where this used to land.
		expect(get(flow).phase).toBe('ready');
		expect(get(flow).route).toBe('pre-signed');

		await flow.confirm();

		// Nothing was asked of the owner: it cannot sign after sign-in, and it does
		// not need to, because the credential was minted at the door.
		expect(signMessage).not.toHaveBeenCalled();
		const call = paymentWriteContract.mock.calls[0][0];
		expect(call.functionName).toBe('registerDelegateViaSignature');
		// The deadline the host signed WITH, travelling beside the signature: it is
		// inside the signed bytes and the contract cannot know it any other way.
		expect(call.args).toEqual([OWNER, SIGNER, 1893456000n, SAVED_SIGNATURE]);
	});

	it('signs in again on the remedy, and carries on with the fresh credential', async () => {
		// THE REMEDY the re-authorise route exists for: a hosted account mints its
		// credentials at sign-in, so the way to get another is to sign in again.
		// Driven from a button, which is a user gesture and therefore popup-safe.
		const FRESH = `0x${'ef'.repeat(65)}` as const;
		const {flowDeps} = unregistered({
			ownerCanSend: false,
			ownerHasWallet: false,
			permissions: [refusedDelegation('denied')],
			credentialAfterSignIn: FRESH,
			// The user answered differently this time, and the outcome moves with the
			// record: a sign-in reporting a refusal while handing over a credential
			// for it is a host contradicting itself, which is not what is being
			// tested here.
			permissionsAfterSignIn: [grantedDelegation()],
		});
		const connection = flowDeps.connection as unknown as {
			disconnect: {mock: {calls: unknown[]}};
			ensureConnected: {mock: {calls: unknown[]}};
		};
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		expect(get(flow).phase).toBe('re-authorise');

		await flow.reauthorise();

		// Signed OUT first, because a connection that is already signed in has
		// nothing to mint.
		expect(connection.disconnect.mock.calls).toHaveLength(1);
		expect(connection.ensureConnected.mock.calls).toHaveLength(1);
		// And back where the user was, now with something to submit.
		expect(get(flow).phase).toBe('ready');
		expect(get(flow).route).toBe('pre-signed');
		// STILL THE SAME ERRAND. This step signs the user out and back in, which
		// replaces the whole account and re-reads every figure; the one thing it
		// must not replace is what the user was trying to buy when it interrupted
		// them.
		expect(get(flow).purpose).toEqual(PURPOSE);
	});

	it('says the user is signed out when they back out of that sign-in', async () => {
		// The one thing about that button that can leave someone worse off than
		// before pressing it, so it is not left to be discovered from a screen
		// that still names their account.
		const {flowDeps} = unregistered({
			ownerCanSend: false,
			ownerHasWallet: false,
		});
		const connection = flowDeps.connection as unknown as {
			ensureConnected: {mockRejectedValueOnce: (e: unknown) => void};
		};
		connection.ensureConnected.mockRejectedValueOnce(
			Object.assign(new Error('User rejected the request'), {code: 4001}),
		);
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.reauthorise();

		expect(get(flow).phase).toBe('re-authorise');
		expect(get(flow).error).toContain('signed out');
	});

	/**
	 * How a hosted sign-in came back empty, which @etherplay/connect 0.6.0 is the
	 * first version to say.
	 *
	 * THIS STEP HAS TO SPEAK FOR ITSELF, unlike the call sites that merely await
	 * a connection and can leave the reporting to the connection's own modal:
	 * signing out is part of the remedy, so however this ends the user is signed
	 * out with this flow still open in front of them.
	 */
	describe('when that sign-in is refused', () => {
		const refusedBy = async (error: unknown) => {
			const {flowDeps} = unregistered({
				ownerCanSend: false,
				ownerHasWallet: false,
				permissions: [refusedDelegation('denied')],
			});
			(
				flowDeps.connection as unknown as {
					ensureConnected: {mockRejectedValueOnce: (e: unknown) => void};
				}
			).ensureConnected.mockRejectedValueOnce(error);
			const flow = createTopUpFlow(flowDeps, CONFIG);

			await flow.start(PURPOSE);
			await flow.choose('wallet');
			await flow.reauthorise();
			return get(flow);
		};

		it('treats a closed popup as the answer it is', async () => {
			// NEW BEHAVIOUR, and the reason this branch stopped keying on
			// `isUserRejectionError` alone: a closed popup rejects with a
			// `ConnectionFailure` carrying no 4001 and not saying "user cancelled", so
			// it used to fall through and be reported as a failure, with a stack trace
			// behind a Details link, for someone who had simply changed their mind.
			//
			// THE REASON IS NOW STATED, not inferred from a missing cause: since
			// 0.13.0 the library says `cancelled` outright, which is what makes this
			// distinguishable from `unreachable`, an answer that carries no cause
			// either and used to be read as somebody changing their mind.
			const state = await refusedBy(
				new ConnectionFailure('Connection cancelled', undefined, 'cancelled'),
			);

			expect(state.phase).toBe('re-authorise');
			expect(state.error).toContain('signed out');
			expect(state.details).toBeUndefined();
		});

		it('says a declined permission was declined, and leaves the way back open', async () => {
			const state = await refusedBy(
				new ConnectionFailure(
					'a required permission was denied',
					{
						type: 'permission-denied',
						message: 'a required permission was denied',
						permissions: [refusedDelegation('denied')],
					},
					// The library's word for it. The host's own payload still says WHICH
					// permission, because that vocabulary is the host's and not the
					// library's.
					'host-refused',
				),
			);

			// STAYS on the step that already carries "Sign in again". Nothing is added
			// and nothing retries on the user's behalf: the remedy for a declined
			// permission is the person answering differently, and that button is how
			// they say so by hand.
			expect(state.phase).toBe('re-authorise');
			expect(state.error).toContain('declined');
			// Not the cancellation wording, which is the whole point of the reason
			// travelling back at all.
			expect(state.error?.toLowerCase()).not.toContain('cancel');
		});

		it('takes the retry away entirely when the origin is blocked', async () => {
			// The consent that would allow this lives in the wallet host, so signing
			// in again cannot reach it. `unavailable` already means "nothing the user
			// does from here can work" and offers Close alone, where `re-authorise`
			// would invite them to press a button that can only fail.
			const state = await refusedBy(
				new ConnectionFailure(
					'https://game.example may not request an account for https://wallet.example',
					{
						type: 'cross-origin-blocked',
						windowOrigin: 'https://game.example',
						signingOrigin: 'https://wallet.example',
					},
					'cross-origin-blocked',
				),
			);

			expect(state.phase).toBe('unavailable');
			expect(state.explanation).toContain('trying again will not change that');
			// The stale route from before the sign-in is cleared with it, so nothing
			// downstream reads this as a registration that is still on offer.
			expect(state.route).toBeUndefined();
		});
	});

	it('offers the remedy when a hosted account cannot produce its credential', async () => {
		// A hosted account cannot sign after sign-in, so a `getDelegation` that
		// fails is not something to report and retry: there is nothing to retry.
		// The library says as much in its own error, and the app has a step for it.
		const {flowDeps} = unregistered({
			savedDelegationSignature: SAVED_SIGNATURE,
			permissions: [grantedDelegation()],
			ownerCanSend: false,
			ownerHasWallet: false,
		});
		const connection = flowDeps.connection as unknown as {
			getDelegation: {mockRejectedValueOnce: (e: unknown) => void};
		};
		connection.getDelegation.mockRejectedValueOnce(
			new Error(
				'no delegation credential for contract 0x; sign in again to request one',
			),
		);
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.confirm();

		expect(get(flow).phase).toBe('re-authorise');
		// And NOT told that a signature failed, which on this path never happened.
		expect(get(flow).error).toBeUndefined();
	});

	it('treats a credential the contract refuses as one to replace, not an error', async () => {
		// Every field stored beside the signature is a copy of what is inside it,
		// so a disagreement cannot be noticed until the contract fails to recover
		// the owner. That is not a contract error to report, it is a credential to
		// throw away - which is what makes the mismatch self-healing.
		const {flowDeps, paymentWriteContract} = unregistered({
			savedDelegationSignature: SAVED_SIGNATURE,
			permissions: [grantedDelegation()],
			ownerCanSend: false,
			ownerHasWallet: false,
		});
		paymentWriteContract.mockRejectedValueOnce(
			Object.assign(new Error('execution reverted'), {
				cause: {data: {errorName: 'InvalidSignature'}},
			}),
		);
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.confirm();

		expect(get(flow).phase).toBe('re-authorise');
		expect(get(flow).error).toBeUndefined();

		// AND IT STICKS. The record belongs to the wallet and the app cannot
		// delete it, so without remembering the refusal, backing out and starting
		// again would pick the same doomed credential and fail the same way.
		await flow.cancel();
		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).phase).toBe('re-authorise');
		expect(paymentWriteContract).toHaveBeenCalledTimes(1);
	});

	it('explains the authorisation BEFORE asking the wallet to sign it', async () => {
		const {flowDeps, signMessage, getDelegation, paymentWriteContract} =
			unregistered();
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		// The confirm step carries the explanation, because it is the step
		// immediately before the wallet opens. Nothing has been touched yet: the
		// user reads what they are about to sign and then acts, in one step
		// rather than reading, clicking, and acting.
		expect(get(flow).phase).toBe('ready');
		expect(get(flow).route).toBe('live-signature');
		expect(signMessage).not.toHaveBeenCalled();
		expect(paymentWriteContract).not.toHaveBeenCalled();

		await flow.confirm();

		expect(signMessage).toHaveBeenCalledTimes(1);
		// Asked for THE PAIR the chain read was scoped to, which is the app's own
		// decision and the thing that can silently be wrong: a credential names
		// the contract and the chain inside its bytes, so asking about the wrong
		// pair produces a signature that cannot verify anywhere.
		expect(getDelegation).toHaveBeenCalledWith({
			chainId: CHAIN_ID,
			contract: REGISTRY,
		});
		// And NO deadline is named. The deadline is inside the signed bytes, so a
		// request naming one only matches a credential minted with the same one:
		// asking for zero would reject a hosted record carrying a real date.
		expect(getDelegation.mock.calls[0][0]).not.toHaveProperty('deadline');
		// The owner is who signs, not the payer and not the signer.
		expect(signMessage.mock.calls[0][1]).toBe(OWNER);

		const call = paymentWriteContract.mock.calls[0][0];
		expect(call.functionName).toBe('registerDelegateViaSignature');
		// A PROMPTED credential carries no deadline: renewing one costs a popup and
		// re-consent in the middle of what the user was doing. Dates are for the
		// auto-signed ones, which are minted with nobody in the loop.
		expect(call.args).toEqual([OWNER, SIGNER, 0n, LIVE_SIGNATURE]);
	});

	it('collapses to a direct registration when the payer IS the owner', async () => {
		// Nothing stops the user pointing the payment rail at the account they
		// signed in as. Asking them to sign a message authorising a key and then
		// to send a transaction from that same account is asking twice for one
		// decision.
		const {flowDeps, paymentWriteContract, signMessage} = unregistered({
			payer: OWNER,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).route).toBe('direct');

		await flow.confirm();

		expect(signMessage).not.toHaveBeenCalled();
		const call = paymentWriteContract.mock.calls[0][0];
		expect(call.functionName).toBe('registerDelegate');
		expect(call.args).toEqual([SIGNER, SIGNER]);
	});

	it('does NOT collapse when the owner cannot send, whatever the addresses say', async () => {
		// A hosted account holds no wallet, so it can never be the payer - but the
		// guard is on being able to send, not on the addresses matching.
		const {flowDeps} = unregistered({
			payer: OWNER,
			ownerCanSend: false,
			ownerHasWallet: false,
			savedDelegationSignature: SAVED_SIGNATURE,
			permissions: [grantedDelegation()],
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).route).toBe('pre-signed');
	});

	it('does an ordinary transfer once the signer is already a delegate', async () => {
		const {flowDeps, sendTransaction, paymentWriteContract} = deps({
			payerBalance: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		expect(get(flow).registering).toBe(false);
		await flow.choose('wallet');
		await flow.confirm();

		expect(paymentWriteContract).not.toHaveBeenCalled();
		expect(sendTransaction).toHaveBeenCalled();
	});
});

describe('createTopUpFlow: the faucet, for an account that cannot send', () => {
	/**
	 * THE BUG THIS GROUP EXISTS FOR (demo-fixes DF3).
	 *
	 * An email account on a phone, on a test chain with a faucet: the account
	 * cannot send, the browser has no wallet, and "Let this browser act for you"
	 * answered "There is no way to pay from this browser yet". The faucet could
	 * not help the ACCOUNT, but it can fund this browser's key, and the
	 * credential minted at sign-in lets anyone submit the registration,
	 * including that key itself.
	 */
	const hosted = (extra: Partial<DepsParams> = {}) =>
		deps({
			payerBalance: 0n,
			accountBalance: 0n,
			ownerCanSend: false,
			ownerHasWallet: false,
			savedDelegationSignature: SAVED_SIGNATURE,
			permissions: [grantedDelegation()],
			walletsAvailable: 0,
			allowed: false,
			credits: CREDITS,
			dispensed: ETH / 10n,
			...extra,
		});

	const FAUCET_CONFIG = {...CONFIG, faucetApi: 'http://faucet.test'};

	/** The faucet's API, recording who it was asked to fund. */
	const stubFaucet = () => {
		const claimed: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init: {body: string}) => {
				claimed.push(JSON.parse(init.body).address);
				return {ok: true, json: async () => ({txHash: '0x' + '11'.repeat(32)})};
			}),
		);
		return claimed;
	};

	it('offers the faucet instead of saying there is no way to pay', async () => {
		const {flowDeps} = hosted();
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);

		await flow.start(PURPOSE);

		const state = get(flow);
		expect(state.phase).toBe('choosing');
		expect(state.methods.filter((m) => m.available).map((m) => m.id)).toEqual([
			'faucet',
		]);
		// The one that can be used is the primary action, not the disabled first.
		expect(state.primaryMethod).toBe('faucet');
	});

	it('funds this browser’s key, then registers it FROM that key with the credential minted at sign-in', async () => {
		const {
			flowDeps,
			signerWriteContract,
			paymentWriteContract,
			accountWriteContract,
		} = hosted();
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);
		const claimed = stubFaucet();

		await flow.start(PURPOSE);
		await flow.choose('faucet');
		expect(get(flow).phase).toBe('empty');
		expect(get(flow).payer).toBe(SIGNER);

		await flow.claim();
		expect(claimed).toEqual([SIGNER]);
		expect(get(flow).phase).toBe('ready');
		expect(get(flow).route).toBe('pre-signed');

		await flow.confirm();

		expect(signerWriteContract).toHaveBeenCalledTimes(1);
		const call = signerWriteContract.mock.calls[0][0];
		expect(call.functionName).toBe('registerDelegateViaSignature');
		expect(call.args).toEqual([OWNER, SIGNER, 0n, SAVED_SIGNATURE]);
		// Nothing to forward: the key is paying for itself, with the faucet's money.
		expect(call.value).toBe(0n);
		expect(paymentWriteContract).not.toHaveBeenCalled();
		expect(accountWriteContract).not.toHaveBeenCalled();
		expect(get(flow).open).toBe(false);

		vi.unstubAllGlobals();
	});

	it('registers although the node asked has not seen the faucet’s money yet', async () => {
		const {flowDeps, signerWriteContract} = hosted();
		signerWriteContract.mockRejectedValueOnce(
			new Error('insufficient funds for gas * price + value: balance 0'),
		);
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);
		stubFaucet();
		await flow.start(PURPOSE);
		await flow.choose('faucet');
		await flow.claim();

		vi.useFakeTimers();
		try {
			const confirmed = flow.confirm();
			await vi.runAllTimersAsync();
			await confirmed;
		} finally {
			vi.useRealTimers();
		}
		expect(signerWriteContract).toHaveBeenCalledTimes(2);
		expect(get(flow).open).toBe(false);

		vi.unstubAllGlobals();
	});

	for (const [how, leave] of [
		[
			'cancelled',
			async (
				flowDeps: TopUpFlowDeps,
				flow: ReturnType<typeof createTopUpFlow>,
			) => {
				vi.spyOn(flowDeps.confirmation, 'ask').mockResolvedValue(true);
				await flow.cancel();
			},
		],
		[
			'another account is there',
			(flowDeps: TopUpFlowDeps) =>
				(flowDeps.signerExecutor as unknown as Writable<unknown>).set({
					status: 'not-connected',
				}),
		],
	] as const) {
		it(`registers nothing more once ${how}, while the node had not seen the money`, async () => {
			const {flowDeps, signerWriteContract} = hosted();
			signerWriteContract.mockRejectedValue(
				new Error('insufficient funds for gas'),
			);
			const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);
			stubFaucet();
			await flow.start(PURPOSE);
			await flow.choose('faucet');
			await flow.claim();

			vi.useFakeTimers();
			try {
				const confirmed = flow.confirm();
				await vi.advanceTimersByTimeAsync(0);
				await leave(flowDeps, flow);
				await vi.runAllTimersAsync();
				await confirmed;
			} finally {
				vi.useRealTimers();
			}
			expect(signerWriteContract).toHaveBeenCalledTimes(1);
			expect(get(flow).phase).not.toBe('sending');

			vi.unstubAllGlobals();
		});
	}

	it('settles the credential BEFORE claiming, so a re-authorise costs no faucet claim', async () => {
		const {flowDeps} = hosted({
			savedDelegationSignature: undefined,
			permissions: [refusedDelegation('denied')],
		});
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);
		const claimed = stubFaucet();

		await flow.start(PURPOSE);
		await flow.choose('faucet');

		expect(get(flow).phase).toBe('re-authorise');
		expect(claimed).toEqual([]);

		vi.unstubAllGlobals();
	});

	it('skips the claim when the key already holds enough to register', async () => {
		// A claim that went through before a registration that did not: asking the
		// faucet again would be refused (one claim a day), and is not needed.
		const {flowDeps, signerWriteContract} = hosted({signerChainBalance: ETH});
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);
		const claimed = stubFaucet();

		await flow.start(PURPOSE);
		await flow.choose('faucet');
		expect(get(flow).phase).toBe('ready');

		await flow.confirm();
		expect(claimed).toEqual([]);
		expect(signerWriteContract).toHaveBeenCalledTimes(1);

		vi.unstubAllGlobals();
	});

	it('is the top-up itself once the key is already a delegate: the claim, and nothing to send', async () => {
		const {
			flowDeps,
			signerWriteContract,
			paymentWriteContract,
			markFundingRequested,
		} = hosted({allowed: true});
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);
		const claimed = stubFaucet();

		await flow.start(PURPOSE);
		await flow.choose('faucet');
		expect(get(flow).phase).toBe('empty');
		await flow.claim();

		expect(claimed).toEqual([SIGNER]);
		expect(signerWriteContract).not.toHaveBeenCalled();
		expect(paymentWriteContract).not.toHaveBeenCalled();
		expect(markFundingRequested).toHaveBeenCalledWith(SIGNER);
		expect(get(flow).open).toBe(false);

		vi.unstubAllGlobals();
	});

	it('is closed once the account has withdrawn this signer, which only the account can undo', async () => {
		const {flowDeps} = hosted({withdrawn: true});
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);

		await flow.start(PURPOSE);

		const faucet = get(flow).methods.find((m) => m.id === 'faucet');
		expect(faucet?.available).toBe(false);
		expect(faucet?.unavailableReason).toContain('withdrew');
	});

	it('asks an owner who signs live BEFORE the claim, and never twice', async () => {
		// An owner whose signature is asked for on demand, on an account that
		// cannot send. The consent is shown on the faucet step, the signature comes
		// before the claim, and the registration that follows asks for nothing.
		const {flowDeps, signMessage, signerWriteContract} = hosted({
			ownerHasWallet: true,
			savedDelegationSignature: undefined,
			permissions: [refusedDelegation('sign-on-demand')],
		});
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);
		const order: string[] = [];
		signMessage.mockImplementation(async () => {
			order.push('sign');
			return LIVE_SIGNATURE;
		});
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				order.push('claim');
				return {ok: true, json: async () => ({txHash: '0x' + '11'.repeat(32)})};
			}),
		);

		await flow.start(PURPOSE);
		await flow.choose('faucet');
		expect(get(flow).phase).toBe('empty');
		expect(get(flow).route).toBe('live-signature');
		expect(get(flow).credentialHeld).toBe(false);
		expect(get(flow).signatureAhead).toBe(true);

		await flow.claim();
		expect(order).toEqual(['sign', 'claim']);
		expect(get(flow).phase).toBe('ready');
		// Nothing left to sign, so `ready` must not explain a signature.
		expect(get(flow).credentialHeld).toBe(true);
		expect(get(flow).signatureAhead).toBe(false);

		await flow.confirm();
		expect(signMessage).toHaveBeenCalledTimes(1);
		const call = signerWriteContract.mock.calls[0][0];
		expect(call.functionName).toBe('registerDelegateViaSignature');
		expect(call.args).toEqual([OWNER, SIGNER, 0n, LIVE_SIGNATURE]);

		vi.unstubAllGlobals();
	});

	it('starts over after signing in again, since the key it would fund may have changed', async () => {
		const {flowDeps} = hosted({
			savedDelegationSignature: undefined,
			permissions: [refusedDelegation('denied')],
			credentialAfterSignIn: SAVED_SIGNATURE,
			permissionsAfterSignIn: [grantedDelegation()],
		});
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('faucet');
		expect(get(flow).phase).toBe('re-authorise');

		await flow.reauthorise();

		expect(get(flow).phase).toBe('choosing');
		expect(get(flow).purpose).toEqual(PURPOSE);
	});

	it('is not offered when this browser has no key of its own to fund', async () => {
		const {flowDeps} = hosted({signerCanSend: false});
		const flow = createTopUpFlow(flowDeps, FAUCET_CONFIG);

		await flow.start(PURPOSE);

		expect(get(flow).phase).toBe('unavailable');
	});
});

describe('createTopUpFlow: the faucet step', () => {
	it('refuses to claim when no faucet is configured, rather than pretending', async () => {
		const {flowDeps} = deps({payerBalance: 0n, credits: CREDITS});
		const flow = createTopUpFlow(flowDeps, {...CONFIG, hasFaucet: false});

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.claim();

		expect(get(flow).phase).toBe('empty');
		expect(get(flow).error).toContain('No faucet');
	});

	it('reports what the faucet actually said when it refuses', async () => {
		// A faucet refuses for ordinary reasons: one claim per address and per IP
		// per day, a recipient already holding enough, a popup simply closed.
		// Swallowing that told the user the claim had completed and then blamed the
		// balance for being empty, which sent them round a loop of re-reading a
		// figure that was never going to change.
		const {flowDeps} = deps({payerBalance: 0n, credits: CREDITS});
		const flow = createTopUpFlow(flowDeps, {
			...CONFIG,
			faucetApi: 'http://faucet.test',
		});

		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: false,
				statusText: 'Too Many Requests',
				json: async () => ({error: 'already claimed today'}),
			})),
		);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.claim();

		const state = get(flow);
		expect(state.phase).toBe('empty');
		expect(state.error).toContain('already claimed today');
		// Still offering the CLAIM, not a Continue that re-reads an untouched
		// balance: nothing was dispensed, so there is nothing new to read.
		expect(state.claimed).toBe(false);

		vi.unstubAllGlobals();
	});

	it('funds the account the modal is NAMING, whoever else claims to be paying', async () => {
		// The faucet target used to be re-derived - from the account executor, or by
		// asking the payment connection again - rather than taken from the payer on
		// screen. Any drift between those and the faucet funded an account the user
		// was not looking at, while the modal went on showing an empty one.
		const {flowDeps} = deps({
			payerBalance: 0n,
			dispensed: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, {
			...CONFIG,
			faucetApi: 'http://faucet.test',
		});

		const claimed: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init: {body: string}) => {
				claimed.push(JSON.parse(init.body).address);
				return {ok: true, json: async () => ({txHash: '0x' + '11'.repeat(32)})};
			}),
		);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		expect(get(flow).payer).toBe(PAYER);

		// The payment connection now answers with somebody else entirely, which is
		// what asking it again would have picked up.
		(
			flowDeps.payment as unknown as {
				connection: {ensureConnected: () => Promise<unknown>};
			}
		).connection.ensureConnected = async () => ({
			step: 'WalletConnected',
			account: {address: OWNER},
		});

		await flow.claim();

		expect(claimed).toEqual([PAYER]);

		vi.unstubAllGlobals();
	});

	it('funds the authenticated account when that is who is paying', async () => {
		// Reached when the account could pay at the moment it was offered and cannot
		// by the time it is chosen, which is the only way this step is met with the
		// account paying: an account that already holds nothing is not offered.
		const {flowDeps, setAccountBalance} = deps({
			payerBalance: ETH,
			accountBalance: ETH,
			dispensed: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, {
			...CONFIG,
			faucetApi: 'http://faucet.test',
		});

		const claimed: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init: {body: string}) => {
				claimed.push(JSON.parse(init.body).address);
				return {ok: true, json: async () => ({txHash: '0x' + '11'.repeat(32)})};
			}),
		);

		await flow.start(PURPOSE);
		setAccountBalance(0n);
		await flow.choose('account');
		expect(get(flow).phase).toBe('empty');

		await flow.claim();

		expect(claimed).toEqual([OWNER]);

		vi.unstubAllGlobals();
	});

	it('trusts what the faucet sent over a wallet balance that is behind', async () => {
		// An injected wallet answers eth_getBalance from a cache until it sees a new
		// block, so the read straight after a claim reports the balance from BEFORE
		// it. Believing that told a user who had just been funded that their account
		// was empty, and offered them a Continue that could only re-read the same
		// stale figure.
		const {flowDeps} = deps({
			payerBalance: 0n, // the wallet insists there is still nothing
			dispensed: ETH, // but the faucet's transaction says otherwise
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, {
			...CONFIG,
			faucetApi: 'http://faucet.test',
		});

		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: true,
				json: async () => ({txHash: '0x' + '11'.repeat(32)}),
			})),
		);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.claim();

		expect(get(flow).phase).toBe('ready');
		expect(get(flow).value).toBe(topUpCeiling(CREDITS));
		// ...and SAYS it is ahead of the read. Sending is safe, but the wallet has
		// to agree before it will sign, and one that is behind shows the old
		// balance and refuses. The user is told, rather than left staring at a
		// wallet claiming they have nothing while the modal insists they do.
		expect(get(flow).fundsPending).toBe(true);

		vi.unstubAllGlobals();
	});

	it('says nothing about a wallet lag when the read already agrees', async () => {
		const {flowDeps} = deps({
			payerBalance: 0n,
			dispensed: ETH,
			credits: CREDITS,
			setBalanceOnClaim: ETH, // the read catches up straight away
		});
		const flow = createTopUpFlow(flowDeps, {
			...CONFIG,
			faucetApi: 'http://faucet.test',
		});

		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: true,
				json: async () => ({txHash: '0x' + '11'.repeat(32)}),
			})),
		);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.claim();

		expect(get(flow).phase).toBe('ready');
		expect(get(flow).fundsPending).toBe(false);

		vi.unstubAllGlobals();
	});

	it('moves on to the transfer once the fauceted funds arrive', async () => {
		const {flowDeps, setPayerBalance} = deps({
			payerBalance: 0n,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, {
			...CONFIG,
			faucetApi: 'http://faucet.test',
		});

		// The faucet API claim path: respond, and have the money land with it.
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				setPayerBalance(ETH);
				return {
					ok: true,
					json: async () => ({txHash: '0x' + '11'.repeat(32)}),
				};
			}),
		);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		expect(get(flow).phase).toBe('empty');

		await flow.claim();

		expect(get(flow).phase).toBe('ready');
		expect(get(flow).value).toBe(topUpCeiling(CREDITS));

		vi.unstubAllGlobals();
	});
});

describe('createTopUpFlow: when connecting a payer fails', () => {
	it('stays open with the reason, because the modal is the only place it shows', async () => {
		const {flowDeps} = deps({payerBalance: ETH, credits: CREDITS});
		(
			flowDeps.payment as unknown as {
				connection: {ensureConnected: () => Promise<unknown>};
			}
		).connection.ensureConnected = async () => {
			throw new Error('no wallet');
		};
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).open).toBe(true);
		expect(get(flow).error).toContain('Could not connect');
	});

	it('names the error in its details where the stack does not (Firefox, DF16)', async () => {
		const {flowDeps} = deps({payerBalance: ETH, credits: CREDITS});
		const error = new Error('no wallet');
		// Firefox's stack is only the frames; Chrome's starts with "Error: ...".
		Object.defineProperty(error, 'stack', {value: 'connect@app.js:1:1'});
		(
			flowDeps.payment as unknown as {
				connection: {ensureConnected: () => Promise<unknown>};
			}
		).connection.ensureConnected = async () => {
			throw error;
		};
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).details).toBe('Error: no wallet\nconnect@app.js:1:1');
	});

	it('closes quietly when the user rejects the wallet prompt', async () => {
		const {flowDeps} = deps({payerBalance: ETH, credits: CREDITS});
		(
			flowDeps.payment as unknown as {
				connection: {ensureConnected: () => Promise<unknown>};
			}
		).connection.ensureConnected = async () => {
			throw Object.assign(new Error('User rejected the request'), {code: 4001});
		};
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).open).toBe(false);
		expect(get(flow).error).toBeUndefined();
	});
});

describe('createTopUpFlow: always asking who pays', () => {
	it('forgets the last wallet before connecting, so the picker always appears', async () => {
		// The payer is whoever is paying THIS time, not the player's identity, so
		// silently reusing the previous choice is wrong here even though it is
		// right for signing in.
		const {flowDeps} = deps({payerBalance: ETH, credits: CREDITS});
		const payment = flowDeps.payment as unknown as {
			connection: {disconnect: ReturnType<typeof vi.fn>};
		};
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(payment.connection.disconnect).toHaveBeenCalled();
	});

	it('connects nothing at all when paying from the account', async () => {
		const {flowDeps} = deps({
			payerBalance: ETH,
			accountBalance: ETH,
			credits: CREDITS,
		});
		const payment = flowDeps.payment as unknown as {
			connection: {
				disconnect: ReturnType<typeof vi.fn>;
				ensureConnected: ReturnType<typeof vi.fn>;
			};
		};
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('account');

		expect(payment.connection.ensureConnected).not.toHaveBeenCalled();
		expect(payment.connection.disconnect).not.toHaveBeenCalled();
	});
});

describe('createTopUpFlow: pricing the reserve', () => {
	it('holds back more than the bare estimate, because the wallet picks the fee', async () => {
		// Reserving exactly what estimateFeesPerGas says produced a top-up the
		// payer could not afford to send, because the wallet adds its own tip and
		// the base fee moves between the estimate and the send.
		const {flowDeps} = deps({payerBalance: topUpCeiling(CREDITS)});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		const value = get(flow).value;
		expect(value).toBe(topUpCeiling(CREDITS) - TOP_UP_COST);
		expect(value + 21_000n * GWEI).toBeLessThan(topUpCeiling(CREDITS));
	});

	it('prefers the 1559 estimate over getGasPrice, which omits the tip', async () => {
		const {flowDeps} = deps({payerBalance: ETH});
		const client = (
			flowDeps.payment as unknown as {
				publicClient: {
					estimateFeesPerGas: ReturnType<typeof vi.fn>;
					getGasPrice: ReturnType<typeof vi.fn>;
				};
			}
		).publicClient;
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(client.estimateFeesPerGas).toHaveBeenCalled();
		expect(client.getGasPrice).not.toHaveBeenCalled();
	});
});

describe('createTopUpFlow: a wallet that holds one account at a time', () => {
	/**
	 * Rabby exposes exactly one account through `eth_accounts`, so picking a
	 * different payer means switching account in the wallet - and the wallet is
	 * then no longer on the account that has to SIGN. Neither failure announces
	 * itself: a signature comes back from the wrong key, and a transaction is
	 * refused, both as an opaque wallet error.
	 *
	 * WHAT IS TESTED HERE CHANGED WITH @etherplay/connect 0.12.0, and the tests
	 * changed with it rather than being deleted. The flow used to read the
	 * wallet's account list itself, decide the answer was no, and park on a
	 * `switch-account` step with a Retry button. It now NAMES THE ADDRESS in
	 * `ensureConnected`, and the library owns everything that follows: it parks on
	 * `connection.addressUnavailable`, the app renders that as an instruction, and
	 * when the user switches account the original request carries on by itself.
	 *
	 * So the app's remaining responsibility is exactly the ASK, and that is what
	 * these assert: the right address, on the right connection, before anything is
	 * signed or sent. Asserting the parking here instead would be testing the
	 * library through a fake that cannot park.
	 */

	/** The address each `ensureConnected` call asked to act as, in order. */
	const addressesAsked = (fn: ReturnType<typeof vi.fn>) =>
		fn.mock.calls.map(
			(call) => (call[1] as {address?: `0x${string}`} | undefined)?.address,
		);
	const unregistered = (extra: Partial<DepsParams> = {}) =>
		deps({
			payerBalance: ETH,
			accountBalance: ETH,
			credits: CREDITS,
			allowed: false,
			...extra,
		});

	it('asks the wallet for the OWNER before signing as the owner', async () => {
		const {flowDeps, signMessage} = unregistered({
			// The user switched to the payer to choose it, so the wallet will now only
			// act as the payer - including when asked to sign as the owner.
			ownerWalletAccounts: [PAYER],
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.confirm();

		// The ask names the OWNER, which is what lets the library park rather than
		// letting a wallet on the payer sign with the wrong key. Asking with no
		// address would resolve instantly against the wrong account, which is the
		// bug `ensureCanSignAs` exists to prevent.
		const asked = addressesAsked(
			flowDeps.connection.ensureConnected as ReturnType<typeof vi.fn>,
		);
		expect(asked).toContain(OWNER);
		expect(signMessage).toHaveBeenCalledTimes(1);
	});

	it('asks the PAYMENT connection for the payer, and only after the signature', async () => {
		const {flowDeps, signMessage, paymentWriteContract} = unregistered({
			ownerWalletAccounts: [PAYER],
			// ...and the payment wallet is left on the owner after that switch, so the
			// transaction cannot go out either until it is switched back.
			payerWalletAccounts: [OWNER],
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.confirm();

		// EACH CONNECTION IS ASKED FOR ITS OWN ACCOUNT. Asking the app connection
		// for the payer, or the rail for the owner, would each be a wallet parked
		// forever on an address it has never held.
		const payment = flowDeps.payment as unknown as {
			connection: {ensureConnected: ReturnType<typeof vi.fn>};
		};
		expect(
			addressesAsked(
				flowDeps.connection.ensureConnected as ReturnType<typeof vi.fn>,
			),
		).toContain(OWNER);
		expect(addressesAsked(payment.connection.ensureConnected)).toContain(PAYER);

		// Signed once, then sent. The order is the point: the signature is obtained
		// while the wallet is on the owner, so a one-account wallet makes one switch
		// each way rather than a dance the user has to work out.
		expect(signMessage).toHaveBeenCalledTimes(1);
		expect(paymentWriteContract).toHaveBeenCalledTimes(1);
		expect(paymentWriteContract.mock.calls[0][0].functionName).toBe(
			'registerDelegateViaSignature',
		);
	});

	it('remembers the app wallet and deliberately forgets the payer', async () => {
		// THE TWO CONNECTIONS WANT OPPOSITE THINGS, and getting this backwards is
		// silent both ways: persisting the payer reintroduces the sticky payer that
		// the rail's disconnect exists to prevent, and failing to persist the app
		// wallet costs the user the wallet it auto-connects to next load.
		const {flowDeps} = unregistered({
			ownerWalletAccounts: [PAYER],
			payerWalletAccounts: [OWNER],
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.confirm();

		const optionsOf = (fn: ReturnType<typeof vi.fn>, address: `0x${string}`) =>
			fn.mock.calls.find(
				(call) =>
					(call[1] as {address?: string} | undefined)?.address === address,
			)?.[2] as {doNotStoreLocally?: boolean} | undefined;

		const payment = flowDeps.payment as unknown as {
			connection: {ensureConnected: ReturnType<typeof vi.fn>};
		};
		expect(
			optionsOf(
				flowDeps.connection.ensureConnected as ReturnType<typeof vi.fn>,
				OWNER,
			)?.doNotStoreLocally,
		).toBe(false);
		expect(
			optionsOf(payment.connection.ensureConnected, PAYER)?.doNotStoreLocally,
		).toBe(true);
	});

	it('treats a dismissed account instruction as a decision, not a failure', async () => {
		// Dismissing the "switch account" instruction settles as
		// `address-unavailable-acknowledged`. The user said no, and they said it to
		// a dialog that already explained itself, so the flow goes quietly back to
		// `ready`. Reporting it in red would be the app arguing with an answer.
		const {flowDeps, signMessage} = unregistered({
			ownerWalletAccounts: [PAYER],
		});
		(
			flowDeps.connection.ensureConnected as unknown as {
				mockRejectedValueOnce: (e: unknown) => void;
			}
		).mockRejectedValueOnce(
			new ConnectionFailure(
				'Connection cancelled',
				undefined,
				'address-unavailable-acknowledged',
			),
		);
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.confirm();

		expect(get(flow).phase).toBe('ready');
		expect(get(flow).error).toBeUndefined();
		expect(signMessage).not.toHaveBeenCalled();
	});

	it('reports a refusal that is NOT a decision', async () => {
		// `unreachable` is an answer the library went to some trouble to produce
		// instead of hanging. Swallowing it the way a cancellation is swallowed
		// would leave the user pressing Confirm on a dialog that does nothing.
		const {flowDeps, signMessage} = unregistered({
			ownerWalletAccounts: [PAYER],
		});
		(
			flowDeps.connection.ensureConnected as unknown as {
				mockRejectedValueOnce: (e: unknown) => void;
			}
		).mockRejectedValueOnce(
			new ConnectionFailure('nope', undefined, 'unreachable'),
		);
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		await flow.confirm();

		expect(get(flow).phase).toBe('ready');
		expect(get(flow).error).toBeTruthy();
		expect(signMessage).not.toHaveBeenCalled();
	});
});

describe('createTopUpFlow: not losing a run to a stray click', () => {
	const unregistered = (extra: Partial<DepsParams> = {}) =>
		deps({
			payerBalance: ETH,
			credits: CREDITS,
			allowed: false,
			...extra,
		});

	it('refuses a dismissal while a wallet is being waited on', async () => {
		// A wallet opens in its own window and takes the focus, so the first click
		// back on the page lands outside the dialog - which the dialog reads as
		// "close me". That tore down a run that had already asked the user to sign:
		// the signature arrived to an abandoned flow and was dropped, no transaction
		// was sent, and nothing on screen said why.
		const {flowDeps, signMessage, paymentWriteContract} = unregistered();
		const flow = createTopUpFlow(flowDeps, CONFIG);

		// Signing takes a while, and the stray click lands in the middle of it.
		let releaseSignature: (() => void) | undefined;
		signMessage.mockImplementationOnce(async () => {
			await new Promise<void>((resolve) => (releaseSignature = resolve));
			return LIVE_SIGNATURE;
		});

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		const signing = flow.confirm();
		await vi.waitFor(() => expect(get(flow).phase).toBe('sending'));

		flow.dismiss();
		expect(get(flow).open).toBe(true);

		releaseSignature?.();
		await signing;

		// The signature was used for what it was granted for.
		expect(paymentWriteContract).toHaveBeenCalledTimes(1);
	});

	it('still closes on a dismissal when nothing is in flight', async () => {
		// The refusal is about a wallet request being open, not about making the
		// modal hard to get out of.
		const {flowDeps} = unregistered();
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		expect(get(flow).phase).toBe('choosing');

		flow.dismiss();

		expect(get(flow).open).toBe(false);
	});

	it('asks before giving up on a request the wallet may still act on', async () => {
		// Cancelling HERE does not cancel it THERE. The request stays in the wallet,
		// and approving it afterwards still goes through - only now the app has
		// stopped watching. Here that means a registration nobody accounted for; in
		// a game whose move is a commit it means a commit on chain that the app does
		// not know it has to reveal.
		const {flowDeps, asking, signMessage} = unregistered();
		const flow = createTopUpFlow(flowDeps, CONFIG);
		signMessage.mockImplementationOnce(
			() => new Promise(() => {}) as Promise<`0x${string}`>,
		);

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		void flow.confirm();
		await vi.waitFor(() => expect(get(flow).phase).toBe('sending'));

		void flow.cancel();
		await vi.waitFor(() => expect(asking().step).toBe('asking'));
		expect(asking().destructive).toBe(true);

		// Thinking better of it leaves the run exactly where it was.
		asking().onCancel();
		await vi.waitFor(() => expect(get(flow).phase).toBe('sending'));
		expect(get(flow).open).toBe(true);

		// Meaning it stops the run.
		void flow.cancel();
		await vi.waitFor(() => expect(asking().step).toBe('asking'));
		asking().onConfirm();
		await vi.waitFor(() => expect(get(flow).open).toBe(false));
	});

	it('takes the question back when the wallet answers while it is up', async () => {
		// The question was about a request that is no longer outstanding, so leaving
		// it on screen would invite an answer to a situation that has moved on.
		const {flowDeps, asking, signMessage} = unregistered();
		const flow = createTopUpFlow(flowDeps, CONFIG);

		let releaseSignature: (() => void) | undefined;
		signMessage.mockImplementationOnce(async () => {
			await new Promise<void>((resolve) => (releaseSignature = resolve));
			return LIVE_SIGNATURE;
		});

		await flow.start(PURPOSE);
		await flow.choose('wallet');
		const run = flow.confirm();
		await vi.waitFor(() => expect(get(flow).phase).toBe('sending'));

		void flow.cancel();
		await vi.waitFor(() => expect(asking().step).toBe('asking'));

		releaseSignature?.();
		await run;

		expect(get(flowDeps.confirmation).step).toBe('idle');
	});

	it('closes immediately when nothing is with the wallet', async () => {
		// With no request outstanding there is nothing to be unsure about, so Cancel
		// must not put a question in the way.
		const {flowDeps, asking} = unregistered();
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.cancel();

		expect(get(flow).open).toBe(false);
		expect(asking().step).toBe('idle');
	});
});

describe('createTopUpFlow: what the confirm step promises', () => {
	const unregistered = (extra: Partial<DepsParams> = {}) =>
		deps({
			payerBalance: ETH,
			credits: CREDITS,
			allowed: false,
			...extra,
		});

	it('promises a wallet prompt for a wallet that prompts', async () => {
		const {flowDeps} = unregistered({walletName: 'MetaMask'});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).phase).toBe('ready');
		expect(get(flow).silentSigner).toBe(false);
	});

	it('does not promise one for the dev wallet, which signs silently', async () => {
		// The burner keeps its key in this browser and signs without showing
		// anything, so "your wallet will ask you to sign" leaves the user waiting
		// for a window that never opens. It says so as `info.autoApproves`.
		const {flowDeps} = unregistered({
			walletName: 'Burner Wallet',
			autoApproves: true,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).phase).toBe('ready');
		expect(get(flow).silentSigner).toBe(true);
	});

	it('promises a prompt for a wallet merely called "Burner Wallet"', async () => {
		const {flowDeps} = unregistered({walletName: 'Burner Wallet'});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).silentSigner).toBe(false);
	});

	it('promises none for any wallet that declares autoApproves', async () => {
		const {flowDeps} = unregistered({
			walletName: 'Dev Burner',
			autoApproves: true,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);

		await flow.start(PURPOSE);
		await flow.choose('wallet');

		expect(get(flow).silentSigner).toBe(true);
	});
});

describe('createTopUpFlow: the payer changing under the modal', () => {
	/** A wallet like Rabby exposes one account at a time; switching is a store update. */
	function switchAccountTo(flowDeps: TopUpFlowDeps, address: `0x${string}`) {
		(
			flowDeps.payment as unknown as {
				connection: {set: (v: unknown) => void};
			}
		).connection.set({step: 'WalletConnected', account: {address}});
	}

	const OTHER = '0x00000000000000000000000000000000000000cC' as const;

	it('follows the wallet to the new account, and re-prices from ITS balance', async () => {
		const {flowDeps, setPayerBalance} = deps({
			payerBalance: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);
		await flow.start(PURPOSE);
		await flow.choose('wallet');
		expect(get(flow).payer).toBe(PAYER);

		// The new account holds less than a full top-up.
		setPayerBalance(topUpCeiling(CREDITS));
		switchAccountTo(flowDeps, OTHER);
		await vi.waitFor(() => expect(get(flow).payer).toBe(OTHER));

		expect(get(flow).value).toBe(topUpCeiling(CREDITS) - TOP_UP_COST);
	});

	it('adopts the account the wallet switched to, which the library does NOT adopt itself', async () => {
		// On an account change the connection keeps the OLD account and records the
		// new one as wallet.accountChanged. Nothing adopts it unless the app does,
		// which is why the modal used to go on naming the previous account.
		const {flowDeps} = deps({payerBalance: ETH, credits: CREDITS});
		const flow = createTopUpFlow(flowDeps, CONFIG);
		await flow.start(PURPOSE);
		await flow.choose('wallet');

		const connection = (
			flowDeps.payment as unknown as {
				connection: {
					set: (v: unknown) => void;
					connectToAddress: ReturnType<typeof vi.fn>;
				};
			}
		).connection;
		connection.set({
			step: 'WalletConnected',
			account: {address: PAYER},
			wallet: {accountChanged: OTHER},
		});

		await vi.waitFor(() => expect(get(flow).payer).toBe(OTHER));
		expect(connection.connectToAddress).toHaveBeenCalledWith(OTHER);
	});

	it('refuses to send an amount sized for a different account', async () => {
		const {flowDeps, sendTransaction} = deps({
			payerBalance: ETH,
			credits: CREDITS,
		});
		const flow = createTopUpFlow(flowDeps, CONFIG);
		await flow.start(PURPOSE);
		await flow.choose('wallet');

		// Switch without letting the watcher run, i.e. the same-tick race.
		(
			flowDeps.payment as unknown as {connection: {set: (v: unknown) => void}}
		).connection.set({step: 'WalletConnected', account: {address: OTHER}});
		await flow.confirm();

		expect(sendTransaction).not.toHaveBeenCalled();
		expect(get(flow).payer).toBe(OTHER);
	});
});
