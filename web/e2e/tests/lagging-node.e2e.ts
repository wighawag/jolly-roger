import type {Page} from '@playwright/test';
import {test, expect, describe} from '../fixtures/test';
import {lagTheNodeOf} from '../fixtures/lagging-node';

/**
 * AN APP ON A PUBLIC RPC (`../fixtures/lagging-node.ts`): several nodes behind
 * one address, some a block behind. Two faults of this kind were met on Sepolia
 * in December 2026: the index stopped for good on a head that went back by one
 * (etherfold, its ADR-0102), which is held here, and a transaction that went
 * through was said to have failed, its receipt asked of a node that had not heard
 * of it (viem before 2.58), which `test/lib/core/connection/late-receipt.test.ts`
 * holds.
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

/**
 * How many workers this page has started. An index that stopped is started again
 * in a new one, which would hide a stop from a test that only looks at the count
 * of greetings.
 */
function workersOf(page: Page): () => number {
	let started = 0;
	page.on('worker', () => started++);
	return () => started;
}

/** Each test owns the one message of the node's account while it runs. */
describe.configure({mode: 'serial'});

describe('An app whose node is several, one of them a block behind', () => {
	test('goes on indexing when the head goes back by one', async ({page}) => {
		const workers = workersOf(page);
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
		expect(workers(), 'the index never stopped').toBe(1);
	});

	/**
	 * Something etherfold stops on for good, and a page can make happen: a node
	 * that names another chain. The worker asks for the chain's id as it loads and
	 * after every fetch.
	 */
	async function nameAnotherChainWhile(page: Page, other: () => boolean) {
		let wrong = 0;
		await page.context().route(
			(url) => url.port === (env.E2E_RPC_PORT || '8545'),
			async (route) => {
				const body = route.request().postDataJSON() as {
					id: number;
					method: string;
				} | null;
				if (body?.method !== 'eth_chainId' || !other()) return route.fallback();
				wrong++;
				return route.fulfill({
					json: {jsonrpc: '2.0', id: body.id, result: '0x2a'},
				});
			},
		);
		return {wrong: () => wrong};
	}

	test('starts an index that stopped again, and says nothing of it', async ({
		page,
	}) => {
		const workers = workersOf(page);
		let other = false;
		const node = await nameAnotherChainWhile(page, () => other);
		await page.goto('/demo/');
		const registry = await registryOf(page);
		const stamp = Date.now();
		await greetFromTheNode(registry, `Stopped ${stamp} 1`);
		await expectIndexed(page, registry, `Stopped ${stamp} 1`);
		expect(workers()).toBe(1);
		other = true;
		// one wrong answer stops it, and it is started again a second later
		await expect.poll(() => node.wrong(), {timeout: 30_000}).toBeGreaterThan(0);
		other = false;
		await greetFromTheNode(registry, `Stopped ${stamp} 2`);
		await expectIndexed(page, registry, `Stopped ${stamp} 2`);
		expect(workers(), 'it was started again').toBeGreaterThan(1);
		await expect(page.getByTestId('index-stopped-banner')).toHaveCount(0);
	});

	test('tells the player once starting it again did not help, and a reload goes on', async ({
		page,
	}) => {
		test.setTimeout(240_000);
		let other = false;
		await nameAnotherChainWhile(page, () => other);
		await page.goto('/demo/');
		const registry = await registryOf(page);
		const stamp = Date.now();
		await greetFromTheNode(registry, `Given up ${stamp} 1`);
		await expectIndexed(page, registry, `Given up ${stamp} 1`);
		other = true;
		const bar = page.getByTestId('index-stopped-banner');
		await expect(bar).toBeVisible({timeout: 120_000});
		await expect(bar).toContainText('This page no longer receives new data.');
		other = false;
		await bar.getByRole('button', {name: 'Reload'}).click();
		await greetFromTheNode(registry, `Given up ${stamp} 2`);
		await expectIndexed(page, registry, `Given up ${stamp} 2`);
		await expect(bar).toHaveCount(0);
	});
});
