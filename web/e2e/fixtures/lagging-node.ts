import type {Page, Route} from '@playwright/test';

/**
 * A PUBLIC RPC, as Sepolia's was found to be on 2026-12-30: many nodes behind
 * one address, some of them a block behind. Of the requests of `page`, one in
 * three is answered by such a node: it reads the chain as of the block before
 * the last, has not heard of what came since (a transaction, its receipt, the
 * funds it gave), and refuses logs it has no block for.
 *
 * The suites otherwise run on one node, which is always right, so nothing they
 * do meets any of it. Which requests lag is a fixed sequence, the same at every
 * run for the same requests. A test that needs one moment rather than many says
 * which requests lag (`lags`) and what the node behind has (`sees`): the e2e
 * node mines on a timer as well, so "one behind" alone may still be further than
 * the page had seen.
 *
 * Written first in conquest.
 */
type Call = {id: number; method: string; params?: unknown[]};

const RPC_PORT = (globalThis as any).process.env.E2E_RPC_PORT || '8545';
/** The block asked for, of the methods that read the state: which parameter. */
const STATE_AT: Record<string, number> = {
	eth_call: 1,
	eth_getBalance: 1,
	eth_getTransactionCount: 1,
	eth_getCode: 1,
};

export async function lagTheNodeOf(
	page: Page,
	options: {
		/** Whether the node behind answers this request: one in three when left out. */
		lags?: (method: string) => boolean;
		/** The last block the node behind has, from the chain's own head: the one before it when left out. */
		sees?: (head: number) => number;
	} = {},
): Promise<{
	/** How many answers came from the node behind. */
	lagged(): number;
}> {
	let requests = 0;
	let lagged = 0;
	const lags = options.lags ?? (() => requests++ % 3 === 0);
	const sees = options.sees ?? ((head) => head - 1);
	const answerBehind = async (route: Route) => {
		const body = route.request().postDataJSON() as Call | Call[] | null;
		// a batch goes whole to one node, a good one here
		if (!body || Array.isArray(body) || !lags(body.method)) {
			return route.continue();
		}
		const ask = async (method: string, params: unknown[] = []) => {
			const response = await route.fetch({
				postData: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
			});
			return ((await response.json()) as {result?: any}).result;
		};
		const answer = (rest: object) => {
			lagged++;
			return route.fulfill({json: {jsonrpc: '2.0', id: body.id, ...rest}});
		};
		const params = body.params ?? [];
		const head = Number(BigInt(await ask('eth_blockNumber')));
		if (head < 1) return route.continue();
		const last = sees(head);
		const behind = `0x${last.toString(16)}`;
		const at = STATE_AT[body.method];
		if (at !== undefined) {
			const block = params[at];
			if (block !== undefined && block !== 'latest') return route.continue();
			const response = await route.fetch({
				postData: JSON.stringify({
					...body,
					params: Object.assign([...params], {[at]: behind}),
				}),
			});
			lagged++;
			return route.fulfill({response});
		}
		switch (body.method) {
			case 'eth_blockNumber':
				return answer({result: behind});
			case 'eth_getBlockByNumber':
				return params[0] === 'latest'
					? answer({result: await ask(body.method, [behind, params[1]])})
					: route.continue();
			case 'eth_getTransactionByHash':
			case 'eth_getTransactionReceipt': {
				const known = await ask(body.method, params);
				return !known || !known.blockNumber || Number(known.blockNumber) > last
					? answer({result: null})
					: route.continue();
			}
			case 'eth_getLogs': {
				const to = (params[0] as {toBlock?: string})?.toBlock;
				return to?.startsWith('0x') && Number(to) > last
					? answer({
							error: {
								code: -32602,
								message: 'block range extends beyond current head block',
							},
						})
					: route.continue();
			}
			default:
				return route.continue();
		}
	};
	// On the context and not the page, where a worker's own requests pass too. A
	// request still out as the test ends has nobody to answer, which is no failure
	// of the test's; any other error is said, and the request fails.
	await page.context().route(
		(url) => url.port === RPC_PORT,
		(route) =>
			answerBehind(route).catch((error) => {
				console.warn(`the lagging node: ${error}`);
				return route.abort().catch(() => undefined);
			}),
	);
	return {lagged: () => lagged};
}
