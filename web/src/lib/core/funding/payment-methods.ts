/**
 * Who pays, as an enumerable set rather than two hardcoded buttons.
 *
 * There are two ways to pay today and a third is planned (a card, with an
 * emulated one for development), so the shape here is a LIST with an
 * availability predicate per entry: adding one is another entry, not a
 * restructure of the flow that shows them. Deliberately not a plugin system -
 * the set is closed, declared in one place, and small.
 *
 * Availability is answered from what is actually there, never assumed:
 * - paying from the account needs the account to have a wallet AND to be able
 *   to cover the transaction plus whatever it forwards, OR a faucet that can
 *   fund it first (`faucetCanFund`);
 * - paying with another wallet needs a wallet to exist to connect to, read from
 *   the payment connection's OWN wallet list, since that is the connection that
 *   will be used;
 * - using the faucet needs a faucet, an account that cannot send (otherwise the
 *   account method already leads to the faucet), and a key of the app's own in
 *   this browser for the faucet to fund, which then carries out the payment
 *   itself. Listed only when all three hold: on a chain with no faucet it is not
 *   a choice at all, and a dead button for it would be noise.
 *
 * ALL CAN BE UNAVAILABLE. An account with no wallet, in a browser with no
 * wallet installed, on a chain with no faucet, can do nothing here: it cannot
 * send, and there is nothing to pay with. That is a real, reachable state, so
 * it gets an honest explanation rather than a disabled button with no reason
 * (or a spinner).
 *
 * PURE, so the whole of "who can pay" is answered by stating a few facts and
 * reading a list. A descendant that needs this answer should call it rather
 * than re-derive a "prefer the account, fall back to a wallet" rule, which is
 * the same rule with none of the reasons attached.
 */

export type PaymentMethodId = 'account' | 'wallet' | 'faucet';

export type PaymentMethod = {
	id: PaymentMethodId;
	label: string;
	/** One line, in a player's terms, on what choosing this does. */
	description: string;
	available: boolean;
	/** Why not, when it is unavailable. Always set when `available` is false. */
	unavailableReason?: string;
};

export type PaymentMethodsInput = {
	/**
	 * What the authenticated account could send right now, after keeping back
	 * the gas of sending it. Zero when it holds nothing, cannot cover the fee, or
	 * has no wallet to send with at all.
	 *
	 * This is `spendableBalance` (or `offerAmount`) from `./funding-math`, not a
	 * raw balance: an account holding exactly the fee can send nothing.
	 */
	accountSpendable: bigint;
	/** Whether the account can submit a transaction (i.e. it has a wallet). */
	ownerCanSend: boolean;
	/** How many wallets the PAYMENT connection can see. */
	walletsAvailable: number;
	/**
	 * A veto on paying with another wallet, from whatever this payment ALSO has
	 * to accomplish.
	 *
	 * Some terminal actions can only be carried out by a particular payer, and
	 * then a third-party wallet is a route that would revert. The reason is
	 * supplied by the caller rather than named here, because what disqualifies a
	 * payer is a property of the action, not of paying: on `with/local-signer`
	 * this is an account that withdrew its authorisation for the signer, which
	 * only an owner-sent registration can clear.
	 *
	 * Saying so keeps the user from choosing a route that could only fail.
	 */
	walletRouteBlocked?: {reason: string};
	/**
	 * Whether a faucet can fund the account before it pays (the app has
	 * PUBLIC_FAUCET_API or PUBLIC_FAUCET_LINK). Then an EMPTY account is still
	 * on offer, and choosing it leads to the faucet first.
	 *
	 * Without it, a fresh burner on a chain with a faucet and no wallet in the
	 * browser (every player on a LAN box) had nothing it could choose: its
	 * account could not pay, there was no other wallet, and the faucet was
	 * offered only to a payer already chosen.
	 */
	faucetCanFund?: boolean;
	/**
	 * Whether the app holds a key of its own in this browser (a local signer)
	 * that the faucet could fund and that can then send for itself.
	 *
	 * Together with `faucetCanFund` and an account that cannot send, this puts
	 * the faucet on offer as a way to pay of its own. Found on a phone: an email
	 * account cannot send, the browser had no wallet, and a faucet was right
	 * there, yet the user was told there was no way to pay at all.
	 */
	signerFundable?: boolean;
	/**
	 * A veto on the faucet route, from whatever this payment ALSO has to
	 * accomplish, worded by the caller for the same reason as
	 * `walletRouteBlocked`.
	 */
	signerRouteBlocked?: {reason: string};
};

const ACCOUNT_DESCRIPTION =
	'One transaction from the account you signed in with. No second wallet to connect.';
const EMPTY_ACCOUNT_DESCRIPTION =
	'Your account is empty: the faucet funds it first, then it pays.';
const WALLET_DESCRIPTION =
	'Connect any wallet and pay from it. It does not have to be the account you signed in with.';
const FAUCET_DESCRIPTION =
	'Free test funds: the faucet funds this browser, which then pays for itself. No wallet needed.';

export function paymentMethods(
	input: PaymentMethodsInput,
): readonly PaymentMethod[] {
	const {accountSpendable, ownerCanSend, walletsAvailable} = input;

	const accountCanPay = ownerCanSend && accountSpendable > 0n;
	const accountFundable =
		!accountCanPay && ownerCanSend && !!input.faucetCanFund;
	const accountAvailable = accountCanPay || accountFundable;
	const walletAvailable = walletsAvailable > 0 && !input.walletRouteBlocked;
	const faucetListed =
		!ownerCanSend && !!input.faucetCanFund && !!input.signerFundable;

	const methods: PaymentMethod[] = [
		{
			id: 'account',
			label: 'Pay from your account',
			description: accountFundable
				? EMPTY_ACCOUNT_DESCRIPTION
				: ACCOUNT_DESCRIPTION,
			available: accountAvailable,
			unavailableReason: accountAvailable
				? undefined
				: ownerCanSend
					? 'This account does not hold enough to cover it.'
					: 'This account has no wallet, so it cannot send a transaction.',
		},
		{
			id: 'wallet',
			label: 'Pay with another wallet',
			description: WALLET_DESCRIPTION,
			available: walletAvailable,
			unavailableReason: walletAvailable
				? undefined
				: input.walletRouteBlocked
					? input.walletRouteBlocked.reason
					: 'No wallet was found in this browser.',
		},
	];
	if (faucetListed) {
		methods.push({
			id: 'faucet',
			label: 'Use the faucet',
			description: FAUCET_DESCRIPTION,
			available: !input.signerRouteBlocked,
			unavailableReason: input.signerRouteBlocked?.reason,
		});
	}
	return methods;
}

/** The subset the user can actually act on. Empty is a real answer. */
export function availablePaymentMethods(
	methods: readonly PaymentMethod[],
): readonly PaymentMethod[] {
	return methods.filter((method) => method.available);
}

/**
 * What to tell a user with nothing to choose from.
 *
 * Worded so that adding the card option later turns this into an OFFER rather
 * than a dead end: the sentence that follows would name it, and everything
 * above stays true.
 */
export const NO_PAYMENT_METHOD_EXPLANATION =
	'There is no way to pay from this browser yet. Your account cannot send a transaction on its own, and no wallet is installed here to pay with. Opening this app in a browser with a wallet, or signing in with an account that has one, will let you continue.';
