type Args = {method: string; params?: any};
export type DebugRequest = (
	args: Args,
	options?: {signal?: AbortSignal},
) => Promise<unknown>;

/**
 * Asks a node by its URL, not through the wallet: a wallet may refuse the methods that
 * trace, or ask its user about them. And a trace can be tens of megabytes, a download
 * that closing the debugger has to stop, which EIP-1193 has no way to say.
 */
export function requestOf(url: string): DebugRequest {
	let id = 0;
	return async ({method, params = []}, {signal} = {}) => {
		const response = await fetch(url, {
			method: 'POST',
			headers: {'content-type': 'application/json'},
			body: JSON.stringify({jsonrpc: '2.0', id: ++id, method, params}),
			signal,
		});
		const answer = await response.json().catch((error) => {
			signal?.throwIfAborted();
			throw new Error(
				`the node at ${url} answered ${response.status}, and nothing that can be read`,
				{cause: error},
			);
		});
		if (answer.error) {
			throw Object.assign(new Error(answer.error.message), {
				code: answer.error.code,
				data: answer.error.data,
			});
		}
		return answer.result;
	};
}
