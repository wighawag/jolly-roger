import {afterEach, describe, expect, it, vi} from 'vitest';
import {requestOf} from '#lib/debug/solidity/requests.js';

afterEach(() => vi.unstubAllGlobals());
const answering = (answer: () => Response | Promise<Response>) => {
	const fetched = vi.fn((_url: string, _init: RequestInit) =>
		Promise.resolve().then(answer),
	);
	vi.stubGlobal('fetch', fetched);
	return fetched;
};

describe("the debugger's requests to the app's node", () => {
	it('asks the URL, and gives the result', async () => {
		const fetched = answering(() => Response.json({result: '0x1'}));
		const {signal} = new AbortController();
		await expect(
			requestOf('http://node')(
				{method: 'eth_chainId', params: ['a']},
				{signal},
			),
		).resolves.toBe('0x1');
		const [url, init] = fetched.mock.calls[0];
		expect(url).toBe('http://node');
		// what makes closing the debugger stop a download
		expect(init.signal).toBe(signal);
		expect(JSON.parse(init.body as string)).toMatchObject({
			method: 'eth_chainId',
			params: ['a'],
		});
	});

	it("keeps the code of the node's error, which says that it does not trace", async () => {
		answering(() => Response.json({error: {code: -32601, message: 'none'}}));
		await expect(
			requestOf('http://node')({method: 'debug_traceCall'}),
		).rejects.toMatchObject({code: -32601, message: 'none'});
	});

	it('says what answered when it was no node', async () => {
		answering(() => new Response('<html>', {status: 502}));
		await expect(
			requestOf('http://node')({method: 'debug_traceCall'}),
		).rejects.toThrow(/http:\/\/node answered 502/);
	});
});
