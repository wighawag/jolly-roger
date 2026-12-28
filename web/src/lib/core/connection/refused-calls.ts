import {decodeFunctionData, parseAbiItem, toFunctionSelector} from 'viem';
import type {AbiFunction} from 'viem';
import {formatAbiItemWithArgs} from 'viem/utils';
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
	/** When, in milliseconds. */
	at: number;
};

/** What was called, as somebody who shows an error knows it. */
export type Called = {
	to: string;
	/** Of the function, with its `0x`, or the whole calldata. */
	data: string;
	/** Whether a call of that function is this one, for one who knows its arguments. */
	isIt?: (call: Call) => boolean;
};

const dataOf = (call: Call) => call.data ?? call.input ?? '0x';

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
 * Arguments as their call has them: an app may give an address in any case, and a number
 * in a struct as a number or as a bigint, which viem writes in quotes.
 */
const asCalled = (written: string) =>
	written
		.replace(/\b0x[0-9a-f]+/gi, (hex) => hex.toLowerCase())
		.replace(/"(-?\d+)"/g, '$1');

/** Whether an error names the arguments of a call, written as viem writes them. */
function hasArguments(text: string, item: AbiFunction, call: Call): boolean {
	const {args = []} = decodeFunctionData({abi: [item], data: dataOf(call)});
	const written = formatAbiItemWithArgs({
		abiItem: item,
		args,
		includeFunctionName: false,
	});
	const said = /^\s*args:\s+/m.exec(text);
	// viem leaves out what would be `()`: no argument, or an empty string alone
	if (!said) return written === '()';
	const rest = text.slice(said.index + said[0].length);
	return `${asCalled(rest)}\n`.startsWith(`${asCalled(`${written}`)}\n`);
}

/**
 * What an error of viem says was called: the contract, the function and its arguments,
 * or the calldata. Not the addresses among the arguments, which are other contracts. An
 * error may be read long after it was made, with other calls of the function since.
 */
export function calledIn(text: string): Called | undefined {
	const line = (name: string) =>
		new RegExp(`^\\s*${name}:\\s+(\\S.*)$`, 'm').exec(text)?.[1].trim();
	const to = (line('address') ?? line('to'))?.toLowerCase();
	if (!to) return undefined;
	const data = line('data');
	if (data) return {to, data};
	const signature = line('function');
	if (!signature) return undefined;
	try {
		const item = parseAbiItem(`function ${signature}`) as AbiFunction;
		return {
			to,
			data: toFunctionSelector(item),
			isIt: (call) => hasArguments(text, item, call),
		};
	} catch {
		return undefined;
	}
}

export function createRefusedCalls(options: {isKept: boolean}) {
	// by the provider that refused them, which says in which world, and with which they go
	const refused = new WeakMap<object, RefusedCall[]>();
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
					const before = refused.get(provider) ?? [];
					refused.set(
						provider,
						[{call, at: Date.now()}, ...before].slice(0, KEPT),
					);
				});
			}
			return answer;
		},
		/** The last one of this function of this contract, in this world. */
		find(
			{to, data, isIt}: Called,
			provider: object,
			since = 0,
		): RefusedCall | undefined {
			return refused
				.get(provider)
				?.find(
					(one) =>
						one.at >= since &&
						one.call.to?.toLowerCase() === to.toLowerCase() &&
						dataOf(one.call).toLowerCase().startsWith(data.toLowerCase()) &&
						(!isIt || isIt(one.call)),
				);
		},
	};
}

/** One for the page: the worlds in it each have a provider, which a call is kept with. */
export const refusedCalls = createRefusedCalls({isKept: ENABLED});
