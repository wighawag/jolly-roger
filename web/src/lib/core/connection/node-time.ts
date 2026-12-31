/**
 * WHAT TIME IT IS AT THE NODE: the `Date` header HTTP puts on its answers, so it
 * takes no RPC method of its own and works with any node.
 *
 * A page on another origin may read that header only if the server says so
 * (`Access-Control-Expose-Headers: Date`). playnet's does; most public nodes do
 * not, and then there is nothing to read (`undefined`).
 */
export type NodeTime = {seconds: number; asked: number; answered: number};

/** How long the first reads of a page may wait for it. */
const TIMEOUT_MS = 3000;

export async function readNodeTime(url: string): Promise<NodeTime | undefined> {
	const asked = Date.now();
	const response = await fetch(url, {
		method: 'POST',
		headers: {'content-type': 'application/json'},
		body: JSON.stringify({
			jsonrpc: '2.0',
			id: 1,
			method: 'eth_chainId',
			params: [],
		}),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const answered = Date.now();
	response.body?.cancel().catch(() => {});
	// away or busy, which is not to say that it does not tell the time
	if (!response.ok) throw new Error(`the node answered ${response.status}`);
	const date = Date.parse(response.headers.get('date') ?? '');
	if (Number.isNaN(date)) return undefined;
	return {seconds: date / 1000, asked, answered};
}
