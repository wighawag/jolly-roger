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
	receiptOf,
	rpc,
	sendThroughApp,
	walletChainId,
	walletNonce,
	waitForWalletNonce,
	waitForWalletOnNode,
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
		test('the app has MetaMask add the dev chain under its exported name and a per-id URL, and the first send there mines', async ({
			appPage,
			metamask,
		}) => {
			const {addNetworkPopup, grantPrompt} = await connectMetaMask(
				appPage,
				metamask,
			);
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

			// MetaMask #47773 (13.55 and later): a network the site adds while
			// connected gets no account, so a send there was refused at once with
			// 4100. @etherplay/connect 0.22 asks the user to connect the site
			// again right after the add, and the app's network modal says so; a
			// MetaMask without the bug is asked nothing. Either way the user's
			// first send on the new chain works.
			if (grantPrompt) {
				expect(
					grantPrompt.appHint,
					'the app explains the account grant MetaMask asks for',
				).toContain('use your account on this network');
			}
			const {hash, error} = await sendThroughApp(appPage, metamask);
			expect(error, 'the send right after the add').toBeUndefined();
			expect((await receiptOf(hash!))?.status).toBe('0x1');
		});
	});

	describe('a network MetaMask already knows', () => {
		test.use({accountIndex: 10});
		test('no add and no account grant: the app only switches, and the first send mines', async ({
			appPage,
			metamask,
		}) => {
			// The path of a user who added the dev chain by hand: MetaMask gives the
			// site its account on a network it did not add while connected, so
			// @etherplay/connect asks nothing more and the network modal closes
			// after the switch. It is also what the app meets after every add once
			// MetaMask fixes #47773 (the library then finds the account and asks
			// nothing), which dappwright cannot measure directly: it cannot drive a
			// MetaMask from before the regression (13.54 fails its onboarding).
			await metamask.wallet.addNetwork({
				networkName: 'dev chain (added by hand)',
				rpc: RPC_URL,
				chainId: CHAIN_ID,
				symbol: 'ETH',
			});
			// Back to the app: with MetaMask's own page in front, MetaMask shows
			// the app's requests there instead of in a popup.
			await appPage.bringToFront();
			await appPage.reload();
			const {addNetworkPopup, grantPrompt} = await connectMetaMask(
				appPage,
				metamask,
			);
			expect(addNetworkPopup, 'no add prompt').toBeUndefined();
			expect(grantPrompt, 'no account grant').toBeUndefined();
			const {hash, error} = await sendThroughApp(appPage, metamask);
			expect(error).toBeUndefined();
			expect((await receiptOf(hash!))?.status).toBe('0x1');
		});
	});

	describe('send', () => {
		test.use({accountIndex: 7});
		test('a send confirmed in MetaMask is mined, as the app and the chain see it', async ({
			appPage,
			metamask,
		}) => {
			await connectMetaMask(appPage, metamask);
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
			const first = await sendThroughApp(appPage, metamask);
			expect(first.error).toBeUndefined();
			expect((await receiptOf(first.hash!))?.status).toBe('0x1');
			const genesisBefore = await genesisHash();

			// UNTIL METAMASK HAS RECORDED THE FIRST TRANSACTION AS MINED, which is
			// what it then remembers across the swap. It asks for the receipt some
			// 3 s after its own send, later than the test sees it, and a swap
			// before that leaves it nothing stale: this passed or failed by the
			// timing. MetaMask's state cannot be read from outside, so this waits
			// long enough and the check after the swap says whether it was.
			await appPage.waitForTimeout(12_000);

			// ONLY the node, same id, fresh state, behind the running purgatory,
			// and at once: the shape that strands MetaMask's cached nonce (F32).
			// MetaMask itself still strands a nonce it chooses (13.56 and 13.60,
			// upstream MetaMask #12211); this passes because the app's sends pass
			// their own nonce, read from the NODE's pending count (`withNodeNonce`;
			// the wallet's own answer is the stale one), which MetaMask honours.
			// So it guards that a swap costs a MetaMask user of the app nothing,
			// and that the stale-nonce detector, which runs on every local dev
			// chain, raises no false alarm. Should the app send the wallet's count
			// again, this fails at the receipt, and the banner is what the user
			// sees.
			await swapForFreshAnvil(CHAIN_ID);
			expect(await genesisHash()).not.toBe(genesisBefore);
			// A MetaMask that stays on the old chain fails here, after 30 s.
			await waitForWalletOnNode(appPage, NODE_URL);
			expect(
				await walletNonce(appPage, metamask.address),
				'MetaMask should still remember the nonce of the old chain, or this test shows nothing',
			).toBe(1);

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
