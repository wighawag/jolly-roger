import {randomBytes} from 'node:crypto';
import {test, expect, describe, fundAddressViaHardhat} from '../fixtures/test';

/**
 * A DEV CHAIN ON A FRESH CHAIN ID, end to end (F32's opt-in,
 * `DEV_CHAIN_ID=fresh`): nothing in the stack may assume 31337.
 *
 * Runs only as its own project, when the run sets `E2E_DEV_CHAIN_ID` (see
 * playwright.config.ts and `pnpm test:e2e:dev-chain-id`): the script then starts
 * its node on that id, deploys, exports and builds against it. The default run
 * pins `DEV_CHAIN_ID` empty (31337) and never sees this file.
 *
 * Deliberately app-agnostic, so every descendant runs it unmodified: it talks
 * to the app's context (`globalThis.context`) rather than to a page's UI.
 */

const CHAIN_ID = Number(process.env.E2E_DEV_CHAIN_ID);
const FAUCET_URL = process.env.E2E_FAUCET_URL;

type Facts = {
	exportedChainId: number;
	walletChainId: number;
	walletFacingUrls: readonly string[];
	account: `0x${string}` | undefined;
};

async function readFacts(
	page: import('@playwright/test').Page,
): Promise<Facts> {
	await page.waitForFunction(() => !!(globalThis as any).context, undefined, {
		timeout: 30_000,
	});
	return page.evaluate(async () => {
		const context = (globalThis as any).context;
		const read = <T>(store: {subscribe: (f: (v: T) => void) => () => void}) => {
			let value: T | undefined;
			store.subscribe((v) => (value = v))();
			return value as T;
		};
		const deployments = read<{chain: {id: number}}>(context.deployments);
		const walletChainId = Number(
			await context.connection.provider.request({method: 'eth_chainId'}),
		);
		return {
			exportedChainId: deployments.chain.id,
			walletChainId,
			walletFacingUrls: context.publicClient.chain.rpcUrls.default.http,
			account: read<`0x${string}` | undefined>(context.account),
		};
	});
}

describe('a dev chain on a fresh chain id', () => {
	test.beforeAll(() => {
		if (!Number.isSafeInteger(CHAIN_ID) || CHAIN_ID === 31337) {
			throw new Error(
				`E2E_DEV_CHAIN_ID must be a fresh dev chain id, got ${process.env.E2E_DEV_CHAIN_ID}`,
			);
		}
	});

	test('the app, its wallet and the wallet-facing URL are on the id, and a send mines', async ({
		connectedPage,
	}) => {
		const page = connectedPage;
		const facts = await readFacts(page);

		expect(facts.exportedChainId).toBe(CHAIN_ID);
		expect(facts.walletChainId).toBe(CHAIN_ID);
		// One RPC URL per id, so MetaMask can add each fresh id as its own network.
		for (const url of facts.walletFacingUrls) {
			expect(new URL(url).searchParams.get('chainId')).toBe(String(CHAIN_ID));
		}
		expect(facts.account).toBeTruthy();
		await fundAddressViaHardhat(facts.account!, '1');

		const receipt = await page.evaluate(async (from) => {
			const context = (globalThis as any).context;
			const hash = await context.connection.provider.request({
				method: 'eth_sendTransaction',
				params: [{from, to: from, value: '0x1'}],
			});
			const r = await context.publicClient.waitForTransactionReceipt({hash});
			return {status: r.status as string};
		}, facts.account!);
		expect(receipt.status).toBe('success');
	});

	test('the faucet pays on the id', async ({page}) => {
		test.skip(!FAUCET_URL, 'this e2e runs no faucet (no E2E_FAUCET_URL)');
		await page.goto('/');
		await readFacts(page);
		// A fresh, empty address: the faucet pays only accounts that hold
		// nothing, and the connected fixtures fund theirs.
		const account = `0x${randomBytes(20).toString('hex')}`;

		const response = await fetch(new URL('/api/claim', FAUCET_URL), {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			body: JSON.stringify({
				token: 'direct-api-call',
				chainId: String(CHAIN_ID),
				address: account,
			}),
		});
		const body = await response.json();
		expect(response.ok, JSON.stringify(body)).toBe(true);

		const status = await page.evaluate(async (hash) => {
			const context = (globalThis as any).context;
			const r = await context.publicClient.waitForTransactionReceipt({hash});
			return r.status as string;
		}, body.txHash as `0x${string}`);
		expect(status).toBe('success');
	});
});
