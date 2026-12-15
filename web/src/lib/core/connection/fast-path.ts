import {
	numberToHex,
	parseTransaction,
	type Hex,
	type TransactionSerialized,
} from 'viem';

/**
 * THE FAST PATH: one request per transaction on a chain known to have it.
 *
 * Sending a transaction through viem costs three requests: `eth_fillTransaction`
 * (nonce, gas, fees), `eth_sendRawTransaction`, then `eth_getTransactionReceipt`
 * from whoever waits for it (and viem-tx-tracker adds a nonce read before and a
 * `eth_getTransaction` after). Against a chain in the tab or on loopback each one
 * is a round trip through a worker or a socket, so a click that sends a move pays
 * them all before the board can move (conquest spike 11, Q6).
 *
 * This wraps an EIP-1193 provider, so EVERY client built over it takes the fast
 * path with no change at the call site: the executor's clients, a world's own
 * wallet clients (template-commit-reveal's seats and revealer), a deploy. It is
 * applied where a provider for such a chain is made (`with/embedded-chain`'s
 * node), never by a caller.
 *
 * - `eth_sendRawTransaction` is sent as `eth_sendRawTransactionSync`, which
 *   mines it (the chain automines) and answers the receipt in the same request.
 *   The caller still gets the hash it asked for; the receipt is KEPT, and a later
 *   `eth_getTransactionReceipt` or `eth_getTransactionByHash` for that hash is
 *   answered from it without a request. So every caller's own wait (`viem`'s
 *   `waitForTransactionReceipt` reads the receipt first and returns at once when
 *   it has one) costs nothing, wherever it waits from: no caller has to learn to
 *   take the receipt the sync send returned.
 * - The fill is done here when it can be: a request that carries its own `gas`
 *   is filled with the nonce this provider tracks (each sender's, from its last
 *   answered count and the receipts it kept) and the fees the chain last filled.
 *   A request without `gas` still goes to the chain (`eth_fillTransaction`
 *   estimates it), because a fixed gas would turn a call the estimate refuses,
 *   with the contract's own error, into a mined revert with none.
 *
 * So a transaction costs two requests (the fill and the sync send) and one where
 * the caller gave its gas; a sender whose client reads its own nonce first
 * (viem-tx-tracker's, the executor's) pays one read more on its first send, and
 * again after anything made the wrapper forget the nonces.
 *
 * WHO MAY USE IT: a chain that answers `eth_sendRawTransactionSync` and mines on
 * receipt (webevm under `auto` mining, a native world node). It is declared by
 * whoever makes the provider, never probed: a probe costs a request, and a chain
 * that knows the method but times out (its mempool holds the transaction) leaves
 * a send whose outcome is a question, which a caller expecting a hash cannot
 * answer. A remote RPC is not wrapped. A chain that turns out NOT to know the
 * method (`-32601`) gets the plain request, and from then on the wrapper passes
 * every request through untouched (it can no longer know the nonces), which is
 * safe: the refused request sent nothing.
 *
 * WHAT IT ASSUMES: it is the only way transactions reach that chain, so the
 * nonces it tracks are the chain's. It forgets the nonces and fees on a send
 * the chain refused, and everything it tracks on a revert or a reset, a nonce
 * set, and any method it does not know to be harmless.
 */

/** The EIP-1193 surface this wraps and returns. */
export type RequestProvider = {
	request(args: {method: string; params?: unknown}): Promise<unknown>;
};

export type FastPathProvider = RequestProvider & {
	/** Drop the kept receipts, nonces and fees (the chain was rewound under it). */
	forget(): void;
};

export type FastPathOptions = {
	/**
	 * Fill a request that carries its own `gas` here (default `true`). `false`
	 * leaves every fill to the chain, keeping only the sync send and the kept
	 * receipts.
	 */
	localFill?: boolean;
	/** How many receipts are kept for the waits that follow a send (default 256). */
	receiptsKept?: number;
	/**
	 * Methods of this chain's own that move no nonce and rewind nothing (a
	 * native node's wake, say), added to the ones known here. Any other method
	 * that is not an `eth_` one makes the wrapper forget what it tracks, which is
	 * safe and costs the fast path until it has learned again.
	 */
	harmless?: Iterable<string>;
	/**
	 * The chain's id, when the maker knows it, so a local fill needs no request
	 * to learn it (otherwise the first `eth_chainId` or chain fill teaches it).
	 */
	chainId?: number;
};

type RpcReceipt = {
	transactionHash: Hex;
	from: Hex;
	blockHash: Hex;
	blockNumber: Hex;
	transactionIndex: Hex;
	effectiveGasPrice?: Hex;
	[key: string]: unknown;
};

type Kept = {receipt: RpcReceipt; raw: Hex};

type Fees =
	| {type: '0x2'; maxFeePerGas: Hex; maxPriorityFeePerGas: Hex}
	| {type: '0x0'; gasPrice: Hex};

/**
 * Methods that move no nonce and rewind nothing, so the tracked state survives
 * them. Any other method that is not a plain `eth_` read makes it forget: being
 * wrong about a nonce costs a refused send, being cautious costs one read.
 */
const HARMLESS = new Set([
	'evm_mine',
	'hardhat_mine',
	'anvil_mine',
	'evm_increaseTime',
	'evm_setNextBlockTimestamp',
	'evm_setBalance',
	'hardhat_setBalance',
	'anvil_setBalance',
	'evm_snapshot',
	'net_version',
	'web3_clientVersion',
]);

/** `eth_` methods that move a nonce outside this provider's sight. */
const NONCE_MOVING_ETH = new Set(['eth_sendTransaction']);

function isMethodNotFound(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	const {code, cause} = error as {code?: unknown; cause?: unknown};
	return code === -32601 || (cause !== error && isMethodNotFound(cause));
}

function lower(value: unknown): string | undefined {
	return typeof value === 'string' ? value.toLowerCase() : undefined;
}

export function createFastPathProvider(
	provider: RequestProvider,
	options: FastPathOptions = {},
): FastPathProvider {
	const {localFill = true, receiptsKept = 256} = options;
	const harmless = new Set([...HARMLESS, ...(options.harmless ?? [])]);

	let sync = true;
	let chainId: Hex | undefined =
		options.chainId === undefined ? undefined : numberToHex(options.chainId);
	let fees: Fees | undefined;
	const nonces = new Map<string, number>();
	const kept = new Map<string, Kept>();

	function forget(): void {
		nonces.clear();
		kept.clear();
		fees = undefined;
	}

	function keep(raw: Hex, receipt: RpcReceipt): void {
		const hash = receipt.transactionHash.toLowerCase();
		kept.delete(hash);
		kept.set(hash, {receipt, raw});
		while (kept.size > receiptsKept) {
			const oldest = kept.keys().next().value;
			if (oldest === undefined) break;
			kept.delete(oldest);
		}
		// Mined, reverted or not: the nonce is spent either way.
		const {nonce} = parseTransaction(raw as TransactionSerialized);
		if (nonce !== undefined) {
			const from = receipt.from.toLowerCase();
			const next = nonce + 1;
			if ((nonces.get(from) ?? -1) < next) nonces.set(from, next);
		}
	}

	/**
	 * A refused send spent no nonce, and the nonce or the fees this provider
	 * handed out for it may be why it was refused: both are learned again.
	 */
	function refused(): void {
		nonces.clear();
		fees = undefined;
	}

	async function sendSync(raw: Hex, params: unknown): Promise<RpcReceipt> {
		try {
			const receipt = (await provider.request({
				method: 'eth_sendRawTransactionSync',
				params,
			})) as RpcReceipt;
			keep(raw, receipt);
			return receipt;
		} catch (error) {
			refused();
			throw error;
		}
	}

	async function sendRaw(raw: Hex): Promise<unknown> {
		try {
			return (await sendSync(raw, [raw])).transactionHash;
		} catch (error) {
			if (!isMethodNotFound(error)) throw error;
		}
		// THE CHAIN DOES NOT HAVE IT, so this wrapper steps aside for good: from
		// here every request is passed through untouched. Not only the sends: a
		// plain send answers no receipt, so the nonces it tracks would go stale
		// and a sender it answered would send a spent nonce. The refused request
		// sent nothing, so sending it plainly now is safe.
		sync = false;
		forget();
		return provider.request({method: 'eth_sendRawTransaction', params: [raw]});
	}

	function transactionOf({receipt, raw}: Kept): Record<string, unknown> {
		const tx = parseTransaction(raw as TransactionSerialized);
		const hex = (value: bigint | number | undefined) =>
			value === undefined ? undefined : numberToHex(value);
		const type =
			tx.type === 'eip1559'
				? '0x2'
				: tx.type === 'eip2930'
					? '0x1'
					: tx.type === 'eip7702'
						? '0x4'
						: tx.type === 'eip4844'
							? '0x3'
							: '0x0';
		return {
			hash: receipt.transactionHash,
			from: receipt.from,
			to: tx.to ?? null,
			nonce: hex(tx.nonce ?? 0),
			gas: hex(tx.gas),
			value: hex(tx.value ?? 0n),
			input: tx.data ?? '0x',
			type,
			chainId: hex(tx.chainId),
			// What geth answers: the price actually paid, for every type.
			gasPrice: receipt.effectiveGasPrice ?? hex(tx.gasPrice),
			...(tx.maxFeePerGas !== undefined
				? {
						maxFeePerGas: hex(tx.maxFeePerGas),
						maxPriorityFeePerGas: hex(tx.maxPriorityFeePerGas),
					}
				: {}),
			...('accessList' in tx && tx.accessList
				? {accessList: tx.accessList}
				: {}),
			// A typed transaction's `v` is its y parity, as a node answers it.
			v: tx.type === 'legacy' ? hex(tx.v) : hex(tx.yParity),
			...(tx.yParity !== undefined ? {yParity: hex(tx.yParity)} : {}),
			r: tx.r,
			s: tx.s,
			blockHash: receipt.blockHash,
			blockNumber: receipt.blockNumber,
			transactionIndex: receipt.transactionIndex,
		};
	}

	function learnFees(tx: Record<string, unknown>): void {
		if (
			typeof tx.maxFeePerGas === 'string' &&
			typeof tx.maxPriorityFeePerGas === 'string'
		) {
			fees = {
				type: '0x2',
				maxFeePerGas: tx.maxFeePerGas as Hex,
				maxPriorityFeePerGas: tx.maxPriorityFeePerGas as Hex,
			};
		} else if (typeof tx.gasPrice === 'string') {
			fees = {type: '0x0', gasPrice: tx.gasPrice as Hex};
		}
	}

	/**
	 * The fees a local fill gives `request`: its own where it set them, the
	 * chain's last fill's otherwise. Undefined (the chain fills it) for anything
	 * this does not model: blobs, authorisations, a type its fees do not match.
	 */
	function feesFor(request: Record<string, unknown>): Fees | undefined {
		if (
			request.authorizationList !== undefined ||
			request.blobVersionedHashes !== undefined
		) {
			return undefined;
		}
		let chosen: Fees | undefined;
		if (typeof request.gasPrice === 'string') {
			chosen = {type: '0x0', gasPrice: request.gasPrice as Hex};
		} else if (typeof request.maxFeePerGas === 'string') {
			const maxFeePerGas = request.maxFeePerGas as Hex;
			const priority =
				typeof request.maxPriorityFeePerGas === 'string'
					? (request.maxPriorityFeePerGas as Hex)
					: fees?.type === '0x2' &&
						  BigInt(fees.maxPriorityFeePerGas) <= BigInt(maxFeePerGas)
						? fees.maxPriorityFeePerGas
						: maxFeePerGas;
			chosen = {type: '0x2', maxFeePerGas, maxPriorityFeePerGas: priority};
		} else if (request.maxPriorityFeePerGas === undefined) {
			chosen = fees;
		}
		if (chosen && request.type !== undefined && request.type !== chosen.type) {
			return undefined;
		}
		return chosen;
	}

	async function fill(params: unknown): Promise<unknown> {
		const [request] = (Array.isArray(params) ? params : []) as [
			Record<string, unknown> | undefined,
		];
		const from = lower(request?.from);
		const known = from === undefined ? undefined : nonces.get(from);

		// Filled here: the caller gave the gas, and everything else is known.
		// The fees the caller set are kept; what it left is the chain's last.
		const filledFees = request ? feesFor(request) : undefined;
		if (
			localFill &&
			request &&
			from !== undefined &&
			typeof request.gas === 'string' &&
			filledFees &&
			chainId &&
			(request.nonce !== undefined || known !== undefined)
		) {
			const nonce =
				typeof request.nonce === 'string'
					? (request.nonce as Hex)
					: numberToHex(known as number);
			return {
				raw: '0x',
				tx: {
					from: request.from,
					to: request.to ?? null,
					nonce,
					gas: request.gas,
					value: request.value ?? '0x0',
					input: request.input ?? request.data ?? '0x',
					chainId,
					...(request.accessList ? {accessList: request.accessList} : {}),
					...filledFees,
					...(filledFees.type === '0x2' ? {gasPrice: null} : {}),
				},
			};
		}

		const forwarded =
			request && request.nonce === undefined && known !== undefined
				? [{...request, nonce: numberToHex(known)}]
				: params;
		const answer = (await provider.request({
			method: 'eth_fillTransaction',
			params: forwarded,
		})) as {tx?: Record<string, unknown>};
		if (answer?.tx) {
			learnFees(answer.tx);
			if (typeof answer.tx.chainId === 'string') {
				chainId ??= answer.tx.chainId as Hex;
			}
		}
		return answer;
	}

	async function transactionCount(params: unknown): Promise<unknown> {
		const [address, tag] = (Array.isArray(params) ? params : []) as [
			unknown,
			unknown,
		];
		const from = lower(address);
		if (tag === 'pending' && from !== undefined) {
			const known = nonces.get(from);
			if (known !== undefined) return numberToHex(known);
		}
		const answer = await provider.request({
			method: 'eth_getTransactionCount',
			params,
		});
		if (tag === 'pending' && from !== undefined && typeof answer === 'string') {
			nonces.set(from, Number(BigInt(answer)));
		}
		return answer;
	}

	async function request(args: {
		method: string;
		params?: unknown;
	}): Promise<unknown> {
		if (!sync) return provider.request(args);
		const {method, params} = args;
		const first = Array.isArray(params) ? params[0] : undefined;
		switch (method) {
			case 'eth_chainId': {
				chainId ??= (await provider.request(args)) as Hex;
				return chainId;
			}
			case 'eth_sendRawTransaction':
				return sendRaw(first as Hex);
			case 'eth_sendRawTransactionSync':
				return sendSync(first as Hex, params);
			case 'eth_getTransactionReceipt': {
				const hit = kept.get(lower(first) ?? '');
				return hit ? hit.receipt : provider.request(args);
			}
			case 'eth_getTransactionByHash': {
				const hit = kept.get(lower(first) ?? '');
				return hit ? transactionOf(hit) : provider.request(args);
			}
			case 'eth_getTransactionCount':
				return transactionCount(params);
			case 'eth_fillTransaction':
				return fill(params);
		}
		if (NONCE_MOVING_ETH.has(method)) {
			nonces.clear();
			return provider.request(args);
		}
		if (method.startsWith('eth_') || harmless.has(method)) {
			return provider.request(args);
		}
		try {
			return await provider.request(args);
		} finally {
			forget();
		}
	}

	return {request, forget};
}
