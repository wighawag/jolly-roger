import type {Page} from '@playwright/test';
import {test, expect, describe} from '../fixtures/test';
import {lagTheNodeOf} from '../fixtures/lagging-node';

/**
 * AN APP ON A PUBLIC RPC (`../fixtures/lagging-node.ts`): several nodes behind
 * one address, some a block behind. Two faults of this kind were met on Sepolia
 * in December 2026: the index stopped for good on a head that went back by one
 * (etherfold, its ADR-0102), and a transaction that went through was said to
 * have failed, its receipt asked of a node that had not heard of it (viem before
 * 2.58).
 */
const env = (globalThis as any).process.env;
const RPC_URL =
	env.E2E_RPC_URL || `http://127.0.0.1:${env.E2E_RPC_PORT || '8545'}`;

/**
 * Sends from the NODE, with an account of its own that no suite claims, so a
 * greeting is a block with one event of ours in it. Its nonce is nobody else's.
 */
const NODE_ACCOUNT_INDEX = 18;
/** `keccak256("setMessage(string)")`, its first four bytes. */
const SET_MESSAGE = '0x368b8772';

async function rpc<T>(method: string, params: unknown[] = []): Promise<T> {
	const response = await fetch(RPC_URL, {
		method: 'POST',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
	});
	const body = (await response.json()) as {result?: T; error?: unknown};
	if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
	return body.result as T;
}

/** One greeting, in a block of its own: the node mines on a timer, so it is asked for the block. */
async function greetFromTheNode(registry: string, message: string) {
	const accounts = await rpc<string[]>('eth_accounts');
	const bytes = new TextEncoder().encode(message);
	const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
	const word = (n: number) => n.toString(16).padStart(64, '0');
	const hash = await rpc<string>('eth_sendTransaction', [
		{
			from: accounts[NODE_ACCOUNT_INDEX],
			to: registry,
			data: `${SET_MESSAGE}${word(32)}${word(bytes.length)}${hex.padEnd(Math.ceil(hex.length / 64) * 64, '0')}`,
		},
	]);
	await rpc('evm_mine');
	expect(await rpc('eth_getTransactionReceipt', [hash])).not.toBeNull();
}

async function registryOf(page: Page): Promise<string> {
	await page.waitForFunction(() => !!(globalThis as any).context, undefined, {
		timeout: 30_000,
	});
	return page.evaluate(
		() =>
			(globalThis as any).context.deployments.get().contracts.GreetingsRegistry
				.address,
	);
}

/**
 * How many greetings the node's account has sent, which is what the index has to
 * say. The message itself comes from the direct read and may show first, beside
 * the count of before, so the number is waited for and never read once.
 */
async function greetingsSoFar(registry: string): Promise<number> {
	const accounts = await rpc<string[]>('eth_accounts');
	const account = accounts[NODE_ACCOUNT_INDEX].slice(2).toLowerCase();
	const logs = await rpc<{topics: string[]}[]>('eth_getLogs', [
		{address: registry, fromBlock: '0x0', toBlock: 'latest'},
	]);
	return logs.filter((log) =>
		log.topics.some((topic) => topic.toLowerCase().endsWith(account)),
	).length;
}

async function expectIndexed(page: Page, registry: string, message: string) {
	const count = page
		.locator('[data-testid="message-row"]')
		.filter({hasText: message})
		.getByTestId('greeting-count');
	await expect(count).toHaveText(
		new RegExp(`^\\s*${await greetingsSoFar(registry)}\\s*$`),
		{timeout: 60_000},
	);
}

/** Each test owns the one message of the node's account while it runs. */
describe.configure({mode: 'serial'});

describe('An app whose node is several, one of them a block behind', () => {
	test('goes on indexing when the head goes back by one', async ({page}) => {
		/** The last block the page's node has, while it is held there. */
		let held: number | undefined;
		let heads = 0;
		await lagTheNodeOf(page, {
			lags: (method) => {
				if (method === 'eth_blockNumber') heads++;
				return held !== undefined;
			},
			sees: (head) => held ?? head,
		});
		await page.goto('/demo/');
		const registry = await registryOf(page);
		const stamp = Date.now();
		// more blocks than the unconfirmed window holds, an event of ours in each: the
		// fault needs one in the very block that leaves the window as the head moves on
		for (let i = 1; i <= 16; i++) {
			await greetFromTheNode(registry, `Behind ${stamp} ${i}`);
		}
		const last = Number(await rpc<string>('eth_blockNumber'));
		for (const head of [last - 1, last, last - 1, last]) {
			held = head;
			// the indexer rests four seconds at the tip, and is not alone in asking
			const before = heads;
			await page.waitForTimeout(9_000);
			expect(heads).toBeGreaterThan(before);
		}
		held = undefined;
		await greetFromTheNode(registry, `Behind ${stamp} over`);
		await expectIndexed(page, registry, `Behind ${stamp} over`);
	});
});
