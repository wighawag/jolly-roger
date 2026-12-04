import {mkdirSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {
	test,
	expect,
	describe,
	CHAIN_ID,
	RPC_URL,
	appFacts,
	connectMetaMask,
	reconnectForMetaMask47773,
	receiptOf,
	rpc,
	sendThroughApp,
	walletChainId,
	waitForWalletNonce,
} from './metamask';
import {
	RUN_STATE_DIR,
	NODE_URL,
	genesisHash,
	anyAnvil,
	persistentAnvil,
	swapForFreshAnvil,
	startNode,
	stopNode,
} from './node';

/**
 * REAL-WALLET SMOKE TESTS (the local-dev spec's Part 5): MetaMask, through
 * dappwright, against the app's production build on a dev chain with a fresh
 * id, behind purgatory as in the dev stack.
 *
 * Run by `pnpm test:e2e:wallets` only (scripts/run-e2e-tests.sh in its
 * real-wallet mode), on demand and before a release, never in `test:e2e` or a
 * template cascade. One worker, in this order: the last two replace the node
 * the others ran on. Each test has its own MetaMask and its own account.
 */

describe('real wallets: MetaMask', () => {
	test.beforeAll(() => {
		if (!Number.isSafeInteger(CHAIN_ID) || CHAIN_ID === 31337) {
			throw new Error(
				`the real-wallet run is on a fresh dev chain id, got E2E_DEV_CHAIN_ID=${CHAIN_ID}`,
			);
		}
	});

	describe('connect', () => {
		test.use({accountIndex: 5});
		test('MetaMask connects through the app wallet picker', async ({
			appPage,
			metamask,
		}) => {
			await connectMetaMask(appPage, metamask);
			const facts = await appFacts(appPage);
			expect(facts.account?.toLowerCase()).toBe(metamask.address.toLowerCase());
		});
	});

	describe('add network', () => {
		test.use({accountIndex: 6});
		test('the app has MetaMask add the dev chain under its exported name and a per-id URL', async ({
			appPage,
			metamask,
		}) => {
			const {addNetworkPopup} = await connectMetaMask(appPage, metamask);
			const facts = await appFacts(appPage);

			expect(facts.exportedChainId).toBe(CHAIN_ID);
			// The project's name, the dev export's (contracts/scripts/export-dev.ts).
			expect(facts.exportedChainName).toMatch(/\(dev\)/);
			for (const url of facts.walletFacingUrls) {
				expect(new URL(url).searchParams.get('chainId')).toBe(String(CHAIN_ID));
			}
			expect(
				addNetworkPopup,
				'MetaMask was asked to add the chain',
			).toBeTruthy();
			expect(addNetworkPopup).toContain(facts.exportedChainName);
			// MetaMask cuts the URL short on screen, so the id itself is checked on
			// the app's side above.
			expect(addNetworkPopup).toContain(
				`${new URL(facts.walletFacingUrls[0]).host}/?chainId=`,
			);
			expect(await walletChainId(appPage)).toBe(CHAIN_ID);

			// MetaMask #47773 (see reconnectForMetaMask47773): a send on the network
			// the app just added is refused, 4100, without a prompt. This is the
			// user's path today. When it starts to pass, MetaMask fixed it: drop
			// the workaround from the other tests and this assertion with it.
			const refused = await appPage.evaluate(async (from) => {
				// A fixed MetaMask prompts instead, and the prompt is never answered.
				const prompted = new Promise<string>((r) =>
					setTimeout(() => r('prompted'), 10_000),
				);
				const sent = (window as any).ethereum
					.request({
						method: 'eth_sendTransaction',
						params: [{from, to: from, value: '0x1'}],
					})
					.then(
						() => 'sent',
						(e: {code?: number}) => e.code,
					);
				return Promise.race([sent, prompted]);
			}, metamask.address);
			expect(refused, 'MetaMask #47773 still refuses the send (4100)').toBe(
				4100,
			);
		});
	});

	describe('send', () => {
		test.use({accountIndex: 7});
		test('a send confirmed in MetaMask is mined, as the app and the chain see it', async ({
			appPage,
			metamask,
		}) => {
			await connectMetaMask(appPage, metamask);
			await reconnectForMetaMask47773(appPage, metamask);
			const {hash, error} = await sendThroughApp(appPage, metamask);
			expect(error).toBeUndefined();

			const fromApp = await appPage.evaluate(async (h) => {
				const context = (globalThis as any).context;
				const r = await context.publicClient.waitForTransactionReceipt({
					hash: h,
				});
				return r.status as string;
			}, hash!);
			expect(fromApp).toBe('success');

			const receipt = await receiptOf(hash!);
			expect(receipt?.status).toBe('0x1');
			const tx = await rpc<{from: string}>(
				RPC_URL,
				'eth_getTransactionByHash',
				[hash],
			);
			expect(tx.from.toLowerCase()).toBe(metamask.address.toLowerCase());
		});
	});

	describe('a node swapped under the wallet', () => {
		test.use({accountIndex: 8});
		test('MetaMask follows the new chain: the next send mines, and no stale-nonce banner', async ({
			appPage,
			metamask,
		}) => {
			test.skip(!anyAnvil(), 'skipped: no anvil on PATH (any version will do)');
			await connectMetaMask(appPage, metamask);
			await reconnectForMetaMask47773(appPage, metamask);
			const first = await sendThroughApp(appPage, metamask);
			expect(first.error).toBeUndefined();
			expect((await receiptOf(first.hash!))?.status).toBe('0x1');
			const genesisBefore = await genesisHash();

			// ONLY the node, same id, fresh state, behind the running purgatory,
			// and at once: the shape that stranded MetaMask 13.50's cached nonce
			// in the spike (F32). MetaMask 13.56 signs the new chain's nonce
			// instead (measured, LD14), so this guards that a swap costs a
			// MetaMask user nothing and that the stale-nonce detector, which runs
			// on every local dev chain, raises no false alarm. Should a MetaMask
			// release strand it again, this fails at the receipt and the banner
			// is what the user sees.
			await swapForFreshAnvil(CHAIN_ID);
			expect(await genesisHash()).not.toBe(genesisBefore);

			const second = await sendThroughApp(appPage, metamask);
			expect(second.error).toBeUndefined();
			const receipt = await receiptOf(second.hash!, 30_000);
			expect(receipt?.status, 'the send after the swap should mine').toBe(
				'0x1',
			);
			const tx = await rpc<{nonce: string}>(
				RPC_URL,
				'eth_getTransactionByHash',
				[second.hash],
			);
			expect(Number(tx.nonce), "the new chain's nonce").toBe(0);
			// The detector re-runs on the transaction observer's events and on a
			// recheck: ask for one, and give both time to be wrong. It is on here
			// (a local dev chain id), which is what makes its silence mean
			// something.
			await appPage.evaluate(() =>
				(globalThis as any).context.nonceCache.recheck(),
			);
			await appPage.waitForTimeout(5_000);
			await expect(appPage.getByTestId('nonce-cache-banner')).toHaveCount(0);
		});
	});

	describe('persistent node', () => {
		test.use({accountIndex: 9});
		test('a persistent anvil keeps the nonce across a restart', async ({
			appPage,
			metamask,
		}) => {
			const anvil = persistentAnvil();
			test.skip(!anvil.ok, anvil.ok ? '' : `skipped: ${anvil.reason}`);

			const stateDir = join(RUN_STATE_DIR, 'anvil');
			mkdirSync(stateDir, {recursive: true});
			const persistent = {DEV_NODE: 'anvil', STATE_DIR: stateDir};
			await stopNode();
			await startNode(persistent);

			await connectMetaMask(appPage, metamask);
			await reconnectForMetaMask47773(appPage, metamask);
			const first = await sendThroughApp(appPage, metamask);
			expect(first.error).toBeUndefined();
			expect((await receiptOf(first.hash!))?.status).toBe('0x1');
			const genesisBefore = await genesisHash();

			// What `pnpm stop` does to the node's pane: anvil dumps its state.
			await stopNode('SIGHUP');
			expect(existsSync(join(stateDir, 'anvil-state.json'))).toBe(true);
			await startNode(persistent);
			expect(await genesisHash()).toBe(genesisBefore);
			await waitForWalletNonce(appPage, metamask.address, NODE_URL);

			const second = await sendThroughApp(appPage, metamask);
			expect(second.error).toBeUndefined();
			expect((await receiptOf(second.hash!))?.status).toBe('0x1');
			const tx = await rpc<{nonce: string}>(
				RPC_URL,
				'eth_getTransactionByHash',
				[second.hash],
			);
			expect(Number(tx.nonce)).toBe(1);
		});
	});
});
