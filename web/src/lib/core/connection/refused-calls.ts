/**
 * The calls a node or a wallet refused lately, as they were asked.
 *
 * An error about a transaction that was never sent names the function and its
 * arguments at best: the call itself is gone by the time anybody reads it. The
 * Solidity debugger (`#lib/debug/solidity`) needs it whole to run it again, on the
 * node of the world it was refused in, so both are kept here, a few of them, in memory.
 */
export type Call = {
	from?: `0x${string}`;
	to?: `0x${string}` | null;
	data?: `0x${string}`;
	value?: `0x${string}`;
	gas?: `0x${string}`;
};

type Request = (args: {method: string; params?: any}) => Promise<unknown>;

export type RefusedCall = {
	call: Call;
	method: string;
	/** Asks the provider that refused it. */
	request: Request;
};

/** What a send asks, before what a read does: a poll that fails is not what a user did. */
const SENDS = ['eth_estimateGas', 'eth_sendTransaction'];
const READS = ['eth_call'];
const KEPT = 20;

/** EIP-1193's "user rejected": a person refused it, not the chain. */
const USER_REJECTED = 4001;

export function createRefusedCalls() {
	let refused: RefusedCall[] = [];
	return {
		/** Hands `answer` back, and keeps what was asked if it is refused. */
		watch<T>(
			answer: Promise<T>,
			args: {method: string; params?: any} | undefined,
			request: Request,
		): Promise<T> {
			const method = args?.method;
			if (method && [...SENDS, ...READS].includes(method)) {
				answer.catch((error) => {
					const call = args.params?.[0];
					if (error?.code === USER_REJECTED || !call) return;
					refused = [{call, method, request}, ...refused].slice(0, KEPT);
				});
			}
			return answer;
		},
		/**
		 * The one a text is about: the last send that was refused by a contract whose
		 * address is in it, else the last read.
		 */
		in(text: string): RefusedCall | undefined {
			const said = text.toLowerCase();
			const named = refused.filter(
				({call}) => call.to && said.includes(call.to.toLowerCase()),
			);
			return named.find(({method}) => SENDS.includes(method)) ?? named[0];
		},
	};
}

/** One for the page: the worlds in it each have a provider, and a call keeps its own. */
export const refusedCalls = createRefusedCalls();
