import type {Transport} from 'viem';
import {chainClockOf, type ChainClock} from './chain-clock';
import type {NodeTime} from './node-time';

/**
 * READS AND ESTIMATES AS OF NOW, on a chain that makes blocks only on demand.
 *
 * A node answers `eth_call` and `eth_estimateGas` at 'latest' with the last
 * block's time. Where a block is made only for a transaction, that is the past:
 * what is allowed now is refused, and a deadline that has passed is still ahead.
 * So the request carries the time (a block override, the fourth parameter), and
 * the node answers as the block about to be made would.
 *
 * It is done under the clients, so no call site has to know. Left alone: a call at
 * a block named by its number, one that brings its own time, and every other
 * request. A chain with no clock (`createChainClock`) is not wrapped at all, so its
 * requests are what they always were.
 *
 * `eth_fillTransaction` (viem's way to ask for gas, nonce and fees in one go) has
 * no such parameter, so a transaction without gas is estimated first, and filled
 * with that.
 *
 * WHAT REFUSES THE PARAMETER is asked again without it. A wallet's own provider
 * may, once reads go through it, and then the answer is the last block's, as it is
 * without any of this.
 */
type Args = {method: string; params?: unknown};
type Request = (args: Args, ...rest: unknown[]) => Promise<unknown>;

const TIMED = ['eth_call', 'eth_estimateGas'];

/** Of the parameters themselves (JSON-RPC's invalid params), not of the call. */
function refusesParameters(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	const {code, cause, data} = error as {
		code?: unknown;
		cause?: unknown;
		data?: {originalError?: unknown} | null;
	};
	return (
		code === -32602 ||
		(cause !== error && refusesParameters(cause)) ||
		(typeof data === 'object' && refusesParameters(data?.originalError))
	);
}

/** The node's time is asked again after this: a device's clock may be changed, or drift. */
const ASK_AGAIN_MS = 60_000;

/**
 * Keeps `clock` told by the node. The first time is waited for, the next ones are
 * not. A node that does not say the time is not asked again.
 */
function keepTold(clock: ChainClock, ask: () => Promise<NodeTime | undefined>) {
	let first: Promise<void> | undefined;
	let askedAt = 0;
	let silent = false;
	async function tell() {
		askedAt = Date.now();
		try {
			const time = await ask();
			if (time) clock.told(time.seconds, time.asked, time.answered);
			else silent = true;
		} catch {
			// away for now: asked again later
		}
	}
	return async () => {
		if (first && !silent && Math.abs(Date.now() - askedAt) >= ASK_AGAIN_MS) {
			void tell();
			return;
		}
		first ??= tell();
		await first;
	};
}

function requestAtPresentTime(
	request: Request,
	clock: ChainClock,
	beTold: () => Promise<void> = async () => {},
): Request {
	async function latestBlock(args: Args, ...rest: unknown[]) {
		const asked = Date.now();
		const block = (await request(args, ...rest)) as {
			number?: string | null;
			timestamp?: string;
		} | null;
		if (block?.number && block.timestamp) {
			clock.saw(
				{number: Number(block.number), timestamp: Number(block.timestamp)},
				asked,
				Date.now(),
			);
		}
		return block;
	}

	let looking: Promise<unknown> | undefined;
	/** One look before the first answer, or a slow clock would read before the last block. */
	async function lookOnce() {
		const telling = beTold();
		if (clock.hasSeenABlock()) return telling;
		looking ??= latestBlock({
			method: 'eth_getBlockByNumber',
			params: ['latest', false],
		})
			.catch(() => undefined)
			.finally(() => (looking = undefined));
		await Promise.all([telling, looking]);
	}

	async function timed(args: Args, ...rest: unknown[]) {
		const [call, block, state, overrides] = args.params as [
			unknown,
			unknown?,
			unknown?,
			{time?: unknown}?,
		];
		if ((block ?? 'latest') !== 'latest' || overrides?.time !== undefined) {
			return request(args, ...rest);
		}
		await lookOnce();
		const time = `0x${Math.floor(clock.now()).toString(16)}`;
		try {
			return await request(
				{...args, params: [call, 'latest', state ?? {}, {...overrides, time}]},
				...rest,
			);
		} catch (error) {
			if (!refusesParameters(error)) throw error;
			return request(args, ...rest);
		}
	}

	return async (args, ...rest) => {
		const {method, params} = args;
		if (!Array.isArray(params)) return request(args, ...rest);
		if (TIMED.includes(method)) return timed(args, ...rest);
		if (method === 'eth_getBlockByNumber' && params[0] === 'latest') {
			const [block] = await Promise.all([latestBlock(args, ...rest), beTold()]);
			return block;
		}
		if (method === 'eth_fillTransaction') {
			const [transaction, ...others] = params as [
				{gas?: unknown},
				...unknown[],
			];
			if (transaction && transaction.gas === undefined) {
				const gas = await timed(
					{method: 'eth_estimateGas', params: [transaction]},
					...rest,
				);
				return request(
					{...args, params: [{...transaction, gas}, ...others]},
					...rest,
				);
			}
		}
		return request(args, ...rest);
	};
}

/**
 * A provider whose reads are as of now, by `clock`; the provider itself without one.
 * `askTime` is how the node is asked the time (`readNodeTime`), where it can be.
 */
export function atPresentTime<
	T extends {request: (...args: never[]) => Promise<unknown>},
>(
	provider: T,
	clock: ChainClock | undefined,
	askTime?: () => Promise<NodeTime | undefined>,
): T {
	if (!clock) return provider;
	const request = requestAtPresentTime(
		(...args) => (provider.request as unknown as Request)(...(args as [Args])),
		clock,
		askTime && keepTold(clock, askTime),
	);
	return new Proxy(provider, {
		get: (target, prop, receiver) =>
			prop === 'request' ? request : Reflect.get(target, prop, receiver),
	});
}

/**
 * The same for a client with a transport of its own (a signer that broadcasts over
 * the app's node), by the clock of the chain `client` reads.
 */
export function transportAtPresentTime<T extends Transport>(
	transport: T,
	client: object,
): T {
	const clock = chainClockOf(client);
	if (!clock) return transport;
	return ((options: Parameters<T>[0]) => {
		const made = transport(options as never);
		return {
			...made,
			request: requestAtPresentTime(made.request as Request, clock),
		};
	}) as unknown as T;
}
