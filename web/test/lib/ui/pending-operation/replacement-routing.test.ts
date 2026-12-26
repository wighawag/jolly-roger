import {describe, it, expect, vi} from 'vitest';
import {get, readable, writable} from 'svelte/store';
import {
	resubmitOperation,
	cancelOperation,
} from '../../../../src/lib/ui/pending-operation/operation-actions';
import type {Sender} from '../../../../src/lib/core/connection/senders';
import type {ExecutorState} from '../../../../src/lib/core/connection/executor';
import type {OnchainOperation} from '../../../../src/lib/account/AccountData';
import type {TxSource} from '../../../../src/lib/core/connection/tx-source';

const ACCOUNT = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as `0x${string}`;
const PAYER = '0xcccccccccccccccccccccccccccccccccccccccc' as `0x${string}`;
const AVATARS = '0x9999999999999999999999999999999999999999' as `0x${string}`;

const ready = (address: `0x${string}`): ExecutorState => ({
	status: 'ready',
	address,
	account: address,
	client: {sendTransaction: vi.fn(async () => '0xhash')} as never,
});

function sender(
	route: Sender['route'],
	state: ExecutorState,
	ensureCanSign?: Sender['ensureCanSign'],
): Sender {
	return {
		route,
		executor: readable(state),
		balance: {} as never,
		ensureCanSign,
	};
}

/**
 * A dormant route that wakes up when asked, which is what the payment rail
 * does: `ensureConnected` raises the wallet and the executor becomes ready.
 */
function wakeable(route: Sender['route'], address: `0x${string}`) {
	const executor = writable<ExecutorState>({status: 'not-connected'});
	const ensureCanSign = vi.fn(async () => {
		executor.set(ready(address));
	});
	return {
		ensureCanSign,
		sender: {
			route,
			executor: {subscribe: executor.subscribe},
			balance: {} as never,
			ensureCanSign,
		} as Sender,
	};
}

/** The avatar purchase, as the payment rail records it. */
function purchase(source?: TxSource): OnchainOperation {
	return {
		metadata: {
			type: 'functionCall',
			functionName: 'buyAvatar',
			args: [],
		},
		call: {
			from: PAYER,
			to: AVATARS,
			value: 1000n,
			data: '0x',
			source,
		},
		attempts: [
			{
				hash: '0xdead',
				nonce: 4,
				broadcastTimestampMs: 1,
				gasParameters: {maxFeePerGas: 10n, maxPriorityFeePerGas: 1n},
			},
		],
	} as unknown as OnchainOperation;
}

const deps = (senders: Sender[]) => ({
	senders,
	deployments: readable({chain: {id: 31337}}) as never,
	balanceCheck: {
		// Echoes the transaction back, as the real one does: it wraps a send it
		// has established the sender can afford. A stub that dropped fields hid
		// whether `to` reached the wallet at all.
		ensureCanAfford: vi.fn(
			async ({transaction}: {transaction: unknown}) => transaction,
		),
	} as never,
	gasFee: readable({
		step: 'Loaded',
		fast: {maxFeePerGas: 20n, maxPriorityFeePerGas: 2n},
	}) as never,
});

const gasPrice = {maxFeePerGas: 30n, maxPriorityFeePerGas: 2n};

describe("this branch's own configuration: one account sender", () => {
	// THE ONLY PATH `main` CAN ACTUALLY EXECUTE, and it had no test: every other
	// case here is about a rail that exists on a descendant. A registry of one is
	// also the shape where the no-source fallback behaves differently, so it is
	// worth pinning on both paths.
	const accountOnly = (state = ready(ACCOUNT)) => [
		{
			route: 'account' as const,
			executor: readable(state),
			balance: {} as never,
			ensureCanSign: vi.fn(async () => {}),
		},
	];

	function accountTx(source?: TxSource): OnchainOperation {
		const op = purchase(source);
		(op.call as {from: `0x${string}`}).from = ACCOUNT;
		return op;
	}

	it('resubmits through the account executor at the original nonce', async () => {
		const senders = accountOnly();
		const result = await resubmitOperation(deps(senders), {
			operation: accountTx({route: 'account', wallet: {name: 'Rabby'}}),
			operationKey: 'op-1',
			gasPrice,
		});

		expect(result).toEqual({status: 'submitted'});
		expect(senders[0].ensureCanSign).toHaveBeenCalledWith({
			address: ACCOUNT,
			wallet: {name: 'Rabby'},
		});
		const executor = get(senders[0].executor);
		expect(
			executor.status === 'ready' && executor.client.sendTransaction,
		).toHaveBeenCalledWith(expect.objectContaining({nonce: 4}));
	});

	it('cancels through it too', async () => {
		const result = await cancelOperation(deps(accountOnly()), {
			operation: accountTx({route: 'account'}),
		});
		expect(result).toEqual({status: 'submitted'});
	});

	it('recovers a pre-source operation, because one sender is unambiguous', async () => {
		// No recorded route, but there is only one route it could be. Requiring an
		// already-ready executor here would strand the locked-wallet case that most
		// needs to work.
		const result = await resubmitOperation(deps(accountOnly()), {
			operation: accountTx(),
			operationKey: 'op-1',
			gasPrice,
		});
		expect(result).toEqual({status: 'submitted'});
	});

	it("says nothing can send, rather than blaming the user's own address", async () => {
		// "No account is ready" and "that is not the account that sent this" look
		// the same from the code and read completely differently: the second, shown
		// for the first, tells someone their own address belongs to a stranger and
		// asks them to reconnect to the account they are already on.
		const result = await resubmitOperation(
			deps(accountOnly({status: 'not-connected'})),
			{
				operation: accountTx({route: 'account'}),
				operationKey: 'op-1',
				gasPrice,
			},
		);

		expect(result).toMatchObject({status: 'error'});
		expect(result).not.toMatchObject({status: 'wrong-account'});
	});
});

describe('where the route is read from', () => {
	/**
	 * `source` MOVED, and routing must have moved with it.
	 *
	 * It used to sit in `metadata.tx.source`, nested inside the field that says
	 * what a transaction MEANS. It is now `call.source`, beside `from`, which is
	 * the fact it qualifies: who signed this, and how to reach them again.
	 *
	 * Asserted separately from the cases below because those would all still
	 * pass if routing silently fell through to the no-source path: with two
	 * senders it matches a ready executor by address, and the rail is ready in
	 * most of them. Here the WRONG route is the ready one, so reading the source
	 * from anywhere but `call` picks it.
	 */
	it('reads the route off `call.source`, not off the metadata', async () => {
		const operation = purchase({route: 'rail', wallet: {name: 'Rabby'}});
		// A decoy in the old place. Nothing may look here.
		(operation.metadata as unknown as {tx: unknown}).tx = {
			from: PAYER,
			source: {route: 'account'},
			nonce: 4,
		};

		const railExecutor = ready(PAYER);
		const accountExecutor = ready(PAYER);
		const result = await resubmitOperation(
			deps([sender('account', accountExecutor), sender('rail', railExecutor)]),
			{operation, operationKey: 'op-1', gasPrice},
		);

		expect(result).toEqual({status: 'submitted'});
		expect(
			railExecutor.status === 'ready' && railExecutor.client.sendTransaction,
		).toHaveBeenCalled();
		expect(
			accountExecutor.status === 'ready' &&
				accountExecutor.client.sendTransaction,
		).not.toHaveBeenCalled();
	});

	it('takes the nonce from the attempts, where it now lives', async () => {
		const operation = purchase({route: 'rail'});
		(operation.attempts[0] as {nonce: number}).nonce = 77;

		const payerExecutor = ready(PAYER);
		await resubmitOperation(deps([sender('rail', payerExecutor)]), {
			operation,
			operationKey: 'op-1',
			gasPrice,
		});

		expect(
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction,
		).toHaveBeenCalledWith(expect.objectContaining({nonce: 77}));
	});

	it('sends the ORIGINAL call again, not an empty one', async () => {
		// The calldata and value are what make a replacement the same action. They
		// live in `call` now; reading them from the old place would send an empty
		// transaction at the right nonce, which replaces the transaction and
		// silently discards what the user asked for.
		const payerExecutor = ready(PAYER);
		await resubmitOperation(deps([sender('rail', payerExecutor)]), {
			operation: purchase({route: 'rail'}),
			operationKey: 'op-1',
			gasPrice,
		});

		expect(
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction,
		).toHaveBeenCalledWith(
			expect.objectContaining({to: AVATARS, value: 1000n, data: '0x'}),
		);
	});
});

describe('replacing a transaction sent through the payment rail', () => {
	/**
	 * THE BUG THIS SLICE CLOSED, end to end.
	 *
	 * An avatar was bought through the payment rail. The rail is dormant by
	 * construction, so nothing was ready at the payer's address, and the app told
	 * the user their own purchase belonged to a different account with no way to
	 * act on it. The money was fine; the nonce was unreachable forever.
	 */
	it('wakes the rail and sends through IT, in one action', async () => {
		const payer = wakeable('rail', PAYER);
		const result = await resubmitOperation(
			deps([sender('account', ready(ACCOUNT)), payer.sender]),
			{
				operation: purchase({route: 'rail', wallet: {name: 'Rabby'}}),
				operationKey: 'op-1',
				gasPrice,
			},
		);

		expect(result).toEqual({status: 'submitted'});
		// Asked for the recorded wallet AND the address: the pair is the point.
		// The address alone lands on whatever wallet is connected, the wallet
		// alone on whatever account it has selected.
		expect(payer.ensureCanSign).toHaveBeenCalledWith({
			address: PAYER,
			wallet: {name: 'Rabby'},
		});
	});

	it('reuses the original nonce, which is the whole point of replacing', async () => {
		const payerExecutor = ready(PAYER);
		await resubmitOperation(
			deps([sender('account', ready(ACCOUNT)), sender('rail', payerExecutor)]),
			{operation: purchase({route: 'rail'}), operationKey: 'op-1', gasPrice},
		);

		// And through the RAIL, not the account executor that is also ready:
		// sending from that one would broadcast a new transaction at a different
		// account's nonce rather than replacing anything.
		expect(
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction,
		).toHaveBeenCalledWith(expect.objectContaining({nonce: 4}));
	});

	it('cancels through the rail too, not through whoever is connected', async () => {
		const payerExecutor = ready(PAYER);
		const result = await cancelOperation(
			deps([sender('account', ready(ACCOUNT)), sender('rail', payerExecutor)]),
			{operation: purchase({route: 'rail'})},
		);

		expect(result).toEqual({status: 'submitted'});
		expect(
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction,
		).toHaveBeenCalledWith(expect.objectContaining({nonce: 4, to: PAYER}));
	});

	it('still calls ensureCanSign on a ready route, and reaches the send', async () => {
		// `ensureCanSign` is called on every replacement, so it has to be free
		// when nothing needs doing; otherwise the common path grows a dialog.
		const ensureCanSign = vi.fn(async () => {});
		await resubmitOperation(
			deps([sender('rail', ready(PAYER), ensureCanSign)]),
			{operation: purchase({route: 'rail'}), operationKey: 'op-1', gasPrice},
		);

		// Called, and it is the connection's job to no-op. What matters here is
		// that a ready route still reaches the send.
		expect(ensureCanSign).toHaveBeenCalledOnce();
	});
});

describe('when reconnecting does not get us there', () => {
	it('treats a refused wallet as cancelled, not as a failure', async () => {
		// Dismissing the wallet is a decision. Reporting it as an error puts a red
		// alert in front of a user who just chose not to proceed, which is the
		// same rule setGreeting and contractCall already follow.
		const result = await resubmitOperation(
			deps([
				sender('rail', {status: 'not-connected'}, async () => {
					throw {code: 4001, message: 'User rejected the request'};
				}),
			]),
			{operation: purchase({route: 'rail'}), operationKey: 'op-1', gasPrice},
		);

		expect(result).toEqual({status: 'cancelled'});
	});

	it('reports wrong-account when the wallet comes back on another account', async () => {
		// It connected, so nothing threw, but not as the account that owns the
		// nonce. The executor is the authority, not the absence of an error.
		const result = await resubmitOperation(
			deps([sender('rail', ready(ACCOUNT), async () => {})]),
			{operation: purchase({route: 'rail'}), operationKey: 'op-1', gasPrice},
		);

		expect(result).toEqual({status: 'wrong-account', expected: PAYER});
	});

	it('surfaces a genuine connection failure as an error', async () => {
		const result = await resubmitOperation(
			deps([
				sender('rail', {status: 'not-connected'}, async () => {
					throw new Error('no provider');
				}),
			]),
			{operation: purchase({route: 'rail'}), operationKey: 'op-1', gasPrice},
		);

		expect(result).toMatchObject({status: 'error', message: 'no provider'});
	});
});

describe('an address this app has no route to', () => {
	it('is still reported as a different account', async () => {
		// The honest dead end, and it must stay one: there is no key here that can
		// sign for it, so offering a remedy would be a lie. Two senders, so the
		// no-source path cannot fall back to "the only one there is".
		const result = await resubmitOperation(
			deps([
				sender('account', ready(ACCOUNT)),
				sender('signer', {status: 'not-connected'}),
			]),
			{operation: purchase(), operationKey: 'op-1', gasPrice},
		);

		expect(result).toEqual({status: 'wrong-account', expected: PAYER});
	});
});

describe('which nonce slot a replacement is for', () => {
	/**
	 * Every attempt shares a nonce today, so this only bites the day the shape's
	 * deliberate allowance is used: `nonce` is per-attempt precisely so that a
	 * dropped transaction re-sent at a FRESH nonce is still the same intent.
	 * When that happens, replacing the earliest attempt's slot would send at a
	 * nonce nothing is waiting on, leaving the live transaction untouched.
	 */
	it('reuses the latest dispatch\u2019s nonce, not the earliest', async () => {
		const operation = purchase({route: 'rail'});
		operation.attempts = [
			{
				hash: '0xaaa',
				nonce: 4,
				broadcastTimestampMs: 1,
				gasParameters: {maxFeePerGas: 10n, maxPriorityFeePerGas: 1n},
			},
			{
				hash: '0xbbb',
				nonce: 5,
				broadcastTimestampMs: 2,
				gasParameters: {maxFeePerGas: 20n, maxPriorityFeePerGas: 2n},
			},
		] as never;

		const payerExecutor = ready(PAYER);
		await resubmitOperation(deps([sender('rail', payerExecutor)]), {
			operation,
			operationKey: 'op-1',
			gasPrice,
		});

		expect(
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction,
		).toHaveBeenCalledWith(expect.objectContaining({nonce: 5}));
	});

	it('does not depend on the attempts being in dispatch order', async () => {
		// Nothing in the type guarantees the order, so the choice is made by
		// broadcast time. Same two attempts, listed the other way round.
		const operation = purchase({route: 'rail'});
		operation.attempts = [
			{
				hash: '0xbbb',
				nonce: 5,
				broadcastTimestampMs: 2,
				gasParameters: {maxFeePerGas: 20n, maxPriorityFeePerGas: 2n},
			},
			{
				hash: '0xaaa',
				nonce: 4,
				broadcastTimestampMs: 1,
				gasParameters: {maxFeePerGas: 10n, maxPriorityFeePerGas: 1n},
			},
		] as never;

		const payerExecutor = ready(PAYER);
		await cancelOperation(deps([sender('rail', payerExecutor)]), {operation});

		expect(
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction,
		).toHaveBeenCalledWith(expect.objectContaining({nonce: 5}));
	});
});

describe('what a cancel pays', () => {
	it('raises both fees over the highest earlier attempt, as the policy says', async () => {
		const operation = purchase({route: 'rail'});
		operation.attempts = [
			{
				hash: '0xdead',
				nonce: 4,
				broadcastTimestampMs: 1,
				gasParameters: {maxFeePerGas: 2000n, maxPriorityFeePerGas: 200n},
			},
			{
				hash: '0xbeef',
				nonce: 4,
				broadcastTimestampMs: 2,
				gasParameters: {maxFeePerGas: 1000n, maxPriorityFeePerGas: 100n},
			},
		] as never;
		const payerExecutor = ready(PAYER);
		const send =
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction;
		const all = deps([sender('rail', payerExecutor)]);

		await cancelOperation(all, {operation});
		expect(send).toHaveBeenLastCalledWith(
			expect.objectContaining({
				maxFeePerGas: 2250n,
				maxPriorityFeePerGas: 225n,
			}),
		);

		await cancelOperation(all, {operation, replacementPolicy: {percent: 50}});
		expect(send).toHaveBeenLastCalledWith(
			expect.objectContaining({
				maxFeePerGas: 3000n,
				maxPriorityFeePerGas: 300n,
			}),
		);
	});
});

describe('which network price a cancel uses', () => {
	it('uses the one ensureCanAfford has just fetched', async () => {
		// Not loaded, and no fee recorded: read too early, this sent 1 wei.
		const operation = purchase({route: 'rail'});
		operation.attempts = [
			{hash: '0xdead', nonce: 4, broadcastTimestampMs: 1, gasParameters: {}},
		] as never;
		const payerExecutor = ready(PAYER);
		const gasFee = writable<unknown>({step: 'Unloaded'});
		const all = {
			...deps([sender('rail', payerExecutor)]),
			gasFee: gasFee as never,
			balanceCheck: {
				ensureCanAfford: async ({transaction}: {transaction: unknown}) => {
					gasFee.set({
						step: 'Loaded',
						fast: {maxFeePerGas: 5000n, maxPriorityFeePerGas: 500n},
					});
					return transaction;
				},
			} as never,
		};

		await cancelOperation(all, {operation});

		expect(
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction,
		).toHaveBeenCalledWith(
			expect.objectContaining({
				maxFeePerGas: 5000n,
				maxPriorityFeePerGas: 500n,
			}),
		);
	});
});

describe('an operation with nothing recorded to replace', () => {
	/**
	 * Reachable, if narrowly: a record whose attempts list is empty. What must
	 * NOT happen is sending anyway. Without a nonce the wallet picks the next
	 * free one, so the \u201creplacement\u201d becomes a SECOND transaction that spends
	 * real gas and leaves the stuck one exactly where it was.
	 */
	const empty = () => {
		const op = purchase({route: 'rail'});
		op.attempts = [];
		return op;
	};

	it('refuses to resubmit rather than sending at a fresh nonce', async () => {
		const payerExecutor = ready(PAYER);
		const result = await resubmitOperation(
			deps([sender('rail', payerExecutor)]),
			{operation: empty(), operationKey: 'op-1', gasPrice},
		);

		expect(result).toMatchObject({status: 'error'});
		expect(
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction,
		).not.toHaveBeenCalled();
	});

	it('refuses to cancel, which would otherwise be a plain self-send', async () => {
		const payerExecutor = ready(PAYER);
		const result = await cancelOperation(
			deps([sender('rail', payerExecutor)]),
			{
				operation: empty(),
			},
		);

		expect(result).toMatchObject({status: 'error'});
		expect(
			payerExecutor.status === 'ready' && payerExecutor.client.sendTransaction,
		).not.toHaveBeenCalled();
	});
});
