import {toFunctionSelector} from 'viem';
import {isUserRejectionError} from '#lib/core/transaction/user-rejection.js';
import {ENABLED} from '#lib/debug/solidity/enabled.js';

/**
 * The calls a node or a wallet refused lately, as they were asked.
 *
 * An error about a transaction that was never sent names the function and its arguments
 * at best: the call itself is gone by the time anybody reads it, and the Solidity
 * debugger (`#lib/debug/solidity`) needs it whole to run it again. So a few of them are
 * kept, in memory, in a build that has the debugger, and none in another.
 */
export type Call = {
	from?: `0x${string}`;
	to?: `0x${string}` | null;
	data?: `0x${string}`;
	input?: `0x${string}`;
	value?: `0x${string}`;
	gas?: `0x${string}`;
};

export type RefusedCall = {
	call: Call;
	/** The provider that refused it, which says which world it was asked in. */
	provider: object;
	/** When, in milliseconds. */
	at: number;
};

/** What was called, as somebody who shows an error knows it. */
export type Called = {
	to: string;
	/** Of the function, with its `0x`, or the whole calldata. */
	data: string;
};

const METHODS = ['eth_estimateGas', 'eth_sendTransaction', 'eth_call'];
const KEPT = 20;

/** A person refused it, not the chain: a wallet may say so inside another error. */
function isRefusedByAPerson(error: unknown): boolean {
	const inner = (error as {data?: {originalError?: unknown}} | undefined)?.data
		?.originalError;
	return (
		isUserRejectionError(error) || (!!inner && isUserRejectionError(inner))
	);
}

/**
 * What an error of viem says was called: the contract and the function it names, or the
 * calldata. Not the addresses among the arguments, which are other contracts.
 */
export function calledIn(text: string): Called | undefined {
	const line = (name: string) =>
		new RegExp(`^\\s*${name}:\\s+(\\S.*)$`, 'm').exec(text)?.[1].trim();
	const to = (line('address') ?? line('to'))?.toLowerCase();
	if (!to) return undefined;
	const data = line('data');
	if (data) return {to, data};
	const signature = line('function');
	try {
		return signature
			? {to, data: toFunctionSelector(`function ${signature}`)}
			: undefined;
	} catch {
		return undefined;
	}
}

export function createRefusedCalls(options: {isKept: boolean}) {
	let refused: RefusedCall[] = [];
	return {
		/** Hands `answer` back, and keeps what was asked of `provider` if it is refused. */
		watch<T>(
			answer: T,
			args: {method: string; params?: any} | undefined,
			provider: object,
		): T {
			if (options.isKept && args && METHODS.includes(args.method)) {
				Promise.resolve(answer).catch((error) => {
					const call = args.params?.[0];
					if (!call || isRefusedByAPerson(error)) return;
					refused = [{call, provider, at: Date.now()}, ...refused].slice(
						0,
						KEPT,
					);
				});
			}
			return answer;
		},
		/** The last one of this function of this contract, in this world. */
		find(
			{to, data}: Called,
			provider: object,
			since = 0,
		): RefusedCall | undefined {
			return refused.find(
				(one) =>
					one.provider === provider &&
					one.at >= since &&
					one.call.to?.toLowerCase() === to.toLowerCase() &&
					(one.call.data ?? one.call.input ?? '0x')
						.toLowerCase()
						.startsWith(data.toLowerCase()),
			);
		},
	};
}

/** One for the page: the worlds in it each have a provider, which a call is kept with. */
export const refusedCalls = createRefusedCalls({isKept: ENABLED});
