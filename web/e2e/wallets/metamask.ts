import {
	test as base,
	expect,
	type BrowserContext,
	type Page,
} from '@playwright/test';
import {bootstrap, type Dappwright} from '@tenkeylabs/dappwright';
import {bytesToHex} from 'viem';
import {mnemonicToAccount} from 'viem/accounts';
import {LAYOUT_SHELL_ROUTE} from '#app-specific/e2e';

/**
 * REAL-WALLET FIXTURES: MetaMask, driven by dappwright, headless.
 *
 * The burner-based suite (`e2e/tests/`) never meets what users run: a wallet
 * that prompts, caches nonces per chain id, and is asked to add the dev chain.
 * These fixtures give each test its OWN MetaMask (its own Chromium profile,
 * bootstrapped with the test mnemonic) with ONE test account imported and
 * selected, so no test inherits another's nonce cache.
 *
 * Deliberately app-agnostic, like `e2e/tests/dev-chain-id.e2e.ts`: they connect
 * through the template's own wallet picker and send through the app's context
 * (`globalThis.context`), so a descendant runs them unmodified.
 */

const env = (globalThis as any).process.env;

/**
 * The MetaMask release dappwright drives. dappwright pins a recommended one per
 * release because its selectors track MetaMask's UI: move both together (the
 * recommendation is `MetaMaskWallet.recommendedVersion` in dappwright).
 * `E2E_METAMASK_VERSION` tries another one.
 */
export const METAMASK_VERSION: string = env.E2E_METAMASK_VERSION || '13.56.0';

/** The mnemonic every dev node funds (hardhat's and anvil's default). */
export const TEST_MNEMONIC =
	'test test test test test test test test test test test junk';

/** The chain the run's node is on (scripts/run-e2e-tests.sh pins it). */
export const CHAIN_ID = Number(env.E2E_DEV_CHAIN_ID);

/** What the wallet and the app talk to: purgatory, in front of the node. */
export const RPC_URL: string = env.E2E_RPC_URL;

/** A dev-node account of the test mnemonic, as MetaMask imports it. */
export function testAccount(index: number): {
	address: `0x${string}`;
	privateKey: `0x${string}`;
} {
	const account = mnemonicToAccount(TEST_MNEMONIC, {addressIndex: index});
	const privateKey = account.getHdKey().privateKey;
	if (!privateKey) throw new Error(`no private key for account ${index}`);
	return {address: account.address, privateKey: bytesToHex(privateKey)};
}

/** One JSON-RPC call, straight to a node (not through the wallet or the app). */
export async function rpc<T = unknown>(
	url: string,
	method: string,
	params: unknown[] = [],
): Promise<T> {
	const response = await fetch(url, {
		method: 'POST',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
	});
	const body = await response.json();
	if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
	return body.result as T;
}

export type MetaMask = {
	wallet: Dappwright;
	context: BrowserContext;
	/** The imported account, the one MetaMask has selected. */
	address: `0x${string}`;
};

type Fixtures = {
	/** Which account of the test mnemonic this test's MetaMask uses. */
	accountIndex: number;
	metamask: MetaMask;
	/** A page of the app, in the MetaMask profile, not yet connected. */
	appPage: Page;
};

export const test = base.extend<Fixtures>({
	accountIndex: [5, {option: true}],

	metamask: async ({accountIndex}, use) => {
		const [wallet, , context] = await bootstrap('', {
			wallet: 'metamask',
			version: METAMASK_VERSION,
			seed: TEST_MNEMONIC,
			headless: true,
		});
		try {
			const account = testAccount(accountIndex);
			await wallet.importPK(account.privateKey);
			await use({wallet, context, address: account.address});
		} finally {
			await context.close();
		}
	},

	appPage: async ({metamask, baseURL}, use) => {
		const page = await metamask.context.newPage();
		// The app's own errors, in the test's output: a real wallet fails in
		// ways the page explains and the test cannot see.
		page.on('console', (m) => {
			if (m.type() === 'error') console.log(`[app] ${m.text().slice(0, 500)}`);
		});
		// A page with the navbar, which `connectMetaMask` connects from: a home
		// page may have none.
		await page.goto(`${baseURL}${LAYOUT_SHELL_ROUTE}`);
		await use(page);
	},
});

export {expect};
export const describe = test.describe;

const WALLET_STATUS = '[data-testid="wallet-status"]';
const NOTIFICATION = /\/notification\.html/;

/** MetaMask's popup window, the one already open or the next to open. */
async function walletPopup(context: BrowserContext, timeout = 30_000) {
	const open = context.pages().find((p) => NOTIFICATION.test(p.url()));
	if (open) return open;
	return context.waitForEvent('page', {
		predicate: (p) => NOTIFICATION.test(p.url()),
		timeout,
	});
}

/**
 * Answer MetaMask's current request with its primary button, whatever the
 * request (connect, add a network, switch, a transaction), and return what the
 * popup said, so a test can assert on it. MetaMask names that button
 * differently per screen, hence the alternatives.
 */
export async function confirmInWallet(
	context: BrowserContext,
	timeout = 30_000,
): Promise<string> {
	const popup = await walletPopup(context, timeout);
	await popup.waitForLoadState();
	const button = popup
		.getByTestId('confirm-footer-button')
		.or(popup.getByTestId('confirm-btn'))
		.or(popup.getByTestId('confirmation-submit-button'))
		.or(popup.getByTestId('page-container-footer-next'))
		.or(popup.getByRole('button', {name: /^(confirm|connect|approve)$/i}))
		.first();
	await button.waitFor({state: 'visible', timeout});
	const text = await popup.locator('body').innerText();
	if (env.E2E_WALLET_DEBUG) {
		console.log(`[wallet popup] ${popup.url()}\n${text.slice(0, 600)}`);
	}
	await button.click();
	return text;
}

/** The app is up: hydrated and done loading its connection (see fixtures/test.ts). */
export async function waitForAppReady(page: Page) {
	await expect(page.locator(`${WALLET_STATUS} button:disabled`)).toHaveCount(
		0,
		{timeout: 30_000},
	);
}

export type ConnectResult = {
	/** What MetaMask showed when the app asked it to add the dev chain. */
	addNetworkPopup?: string;
	/**
	 * A wallet prompt that came up once MetaMask was already on the dev chain:
	 * the account grant @etherplay/connect 0.22 asks for after an add, while
	 * MetaMask has #47773 (a network the site added gets no account), with the
	 * app's network-modal hint at that moment. Absent once MetaMask is fixed:
	 * the library then finds the account and asks nothing.
	 */
	grantPrompt?: {popup: string; appHint: string};
};

/**
 * Connect the app to MetaMask the way a user does: the navbar's Connect, the
 * app's wallet picker, MetaMask's connect prompt, then the app's own "Switch
 * Network" step, which has MetaMask add the dev chain (a chain id it has never
 * seen) and switch to it.
 */
export async function connectMetaMask(
	page: Page,
	metamask: MetaMask,
): Promise<ConnectResult> {
	const result: ConnectResult = {};
	await waitForAppReady(page);
	await page
		.getByRole('button', {name: /^connect$/i})
		.first()
		.click();

	const dialog = page.locator('[role="dialog"]');
	await expect(dialog.first()).toContainText(/wallets available/i);
	await dialog.locator('button', {hasText: 'MetaMask'}).first().click();
	await metamask.wallet.approve();

	const switchNetwork = page.getByRole('button', {name: /^switch network$/i});
	const deadline = Date.now() + 60_000;
	while (Date.now() < deadline) {
		if (
			(await page.locator(WALLET_STATUS).getAttribute('data-connected')) ===
				'true' &&
			(await walletChainId(page)) === CHAIN_ID &&
			!(await dialog.first().isVisible()) &&
			// Nothing MetaMask still asks (the account grant follows the add).
			!metamask.context.pages().some((p) => NOTIFICATION.test(p.url()))
		) {
			break;
		}
		if (await switchNetwork.isVisible()) {
			await switchNetwork.click({timeout: 5_000}).catch(() => {});
			const shown = await confirmInWallet(metamask.context, 15_000).catch(
				() => undefined,
			);
			if (shown && /^\s*add\b/i.test(shown) && !result.addNetworkPopup) {
				result.addNetworkPopup = shown;
			}
			continue;
		}
		// A request MetaMask holds open: the switch that follows an add, or the
		// account grant that follows the switch (see ConnectResult.grantPrompt).
		const pending = metamask.context
			.pages()
			.find((p) => NOTIFICATION.test(p.url()));
		if (pending) {
			const onDevChain = (await walletChainId(page)) === CHAIN_ID;
			const appHint = onDevChain
				? await page
						.getByTestId('chain-switch-hint')
						.innerText({timeout: 2_000})
						.catch(() => '')
				: '';
			const shown = await confirmInWallet(metamask.context, 5_000).catch(
				() => undefined,
			);
			if (onDevChain && shown !== undefined && !result.grantPrompt) {
				result.grantPrompt = {popup: shown, appHint};
				if (env.E2E_WALLET_DEBUG) console.log(`[grant prompt] app: ${appHint}`);
			}
			continue;
		}
		await page.waitForTimeout(500);
	}
	await expect(page.locator(WALLET_STATUS)).toHaveAttribute(
		'data-connected',
		'true',
	);
	expect(await walletChainId(page)).toBe(CHAIN_ID);
	return result;
}

/**
 * Wait until MetaMask's view of `address`'s nonce is the node's. After the
 * node comes back from a restart MetaMask answers from its own state for a few
 * seconds (measured: 0 for an account at 1), so a send in that window signs a
 * nonce the chain already used and is refused ("nonce too low").
 */
export async function waitForWalletNonce(
	page: Page,
	address: string,
	node: string,
) {
	const expected = Number(
		await rpc<string>(node, 'eth_getTransactionCount', [address, 'pending']),
	);
	await expect
		.poll(
			() =>
				walletNonce(page, address)
					// MetaMask refuses requests while the node is still coming back:
					// keep polling rather than fail on the first refusal.
					.catch(() => -1),
			{
				timeout: 30_000,
				message: `MetaMask's nonce for ${address} should reach ${expected}`,
			},
		)
		.toBe(expected);
}

/** What MetaMask answers for `address`'s next nonce: its own count. */
export function walletNonce(page: Page, address: string): Promise<number> {
	return page.evaluate(
		async (a) =>
			Number(
				await (window as any).ethereum.request({
					method: 'eth_getTransactionCount',
					params: [a, 'pending'],
				}),
			),
		address,
	);
}

/**
 * Wait until MetaMask follows a node that replaced the one it knew at the same
 * chain id: its latest block no higher than the node's. Its block tracker keeps
 * the old chain's height for a moment, and a request it pins to that block fails
 * on the new, shorter chain (measured after a swap: anvil answering "block height
 * is 1 but requested was 77"). A send made at once after the swap failed with
 * "Internal JSON-RPC error" in 2 of 4 full runs (LD18, beside other suites),
 * most likely for that reason; with a wait first, 8 of 8 passed.
 *
 * The block only, NOT the nonce: MetaMask keeps the old chain's for good.
 */
export async function waitForWalletOnNode(page: Page, node: string) {
	await expect
		.poll(
			async () => {
				const [wallet, chain] = await Promise.all([
					page
						.evaluate(async () =>
							Number(
								await (window as any).ethereum.request({
									method: 'eth_blockNumber',
								}),
							),
						)
						.catch(() => Number.MAX_SAFE_INTEGER),
					rpc<string>(node, 'eth_blockNumber').then(Number),
				]);
				return wallet <= chain;
			},
			{
				timeout: 30_000,
				message: "MetaMask's latest block should be the new chain's",
			},
		)
		.toBe(true);
}

/** The chain id MetaMask reports to the page. */
export async function walletChainId(page: Page): Promise<number> {
	return page.evaluate(async () =>
		Number(await (window as any).ethereum.request({method: 'eth_chainId'})),
	);
}

/** Facts the app holds, read from its context. */
export async function appFacts(page: Page): Promise<{
	account: `0x${string}` | undefined;
	exportedChainId: number;
	exportedChainName: string;
	walletFacingUrls: readonly string[];
}> {
	await page.waitForFunction(() => !!(globalThis as any).context, undefined, {
		timeout: 30_000,
	});
	return page.evaluate(() => {
		const context = (globalThis as any).context;
		const read = <T>(store: {subscribe: (f: (v: T) => void) => () => void}) => {
			let value: T | undefined;
			store.subscribe((v) => (value = v))();
			return value as T;
		};
		const deployments = read<{chain: {id: number; name: string}}>(
			context.deployments,
		);
		return {
			account: read<`0x${string}` | undefined>(context.account),
			exportedChainId: deployments.chain.id,
			exportedChainName: deployments.chain.name,
			walletFacingUrls: context.publicClient.chain.rpcUrls.default.http,
		};
	});
}

/**
 * A self-transfer through the app's own account executor (the tracked client
 * every send of the app goes through, so the app observes it), confirmed in
 * MetaMask. Returns the hash, or the error the app got.
 */
export async function sendThroughApp(
	page: Page,
	metamask: MetaMask,
): Promise<{hash?: `0x${string}`; error?: string}> {
	const sent = page.evaluate(async () => {
		const context = (globalThis as any).context;
		let executor: any;
		context.accountExecutor.subscribe((v: unknown) => (executor = v))();
		if (executor?.status !== 'ready') {
			return {error: `account executor ${executor?.status}`};
		}
		try {
			const hash = await executor.client.sendTransaction({
				account: executor.account,
				to: executor.address,
				value: 1n,
				// What every send of the app says of itself: its transaction list
				// reads it, and may be the page this runs on.
				metadata: {type: 'unknown', name: 'e2e transfer', data: []},
			});
			return {hash};
		} catch (e) {
			return {error: String((e as Error)?.message ?? e).slice(0, 500)};
		}
	});
	// Whichever comes first: MetaMask's confirmation, or the app's answer (an
	// error before the request ever reached the wallet).
	const early = await Promise.race([
		sent.then((r) => ({settled: r})),
		walletPopup(metamask.context, 30_000).then(() => undefined),
	]);
	if (early) return early.settled;
	await confirmInWallet(metamask.context);
	return sent;
}

/** The receipt of `hash` on the chain, or null if it is not mined within `ms`. */
export async function receiptOf(
	hash: `0x${string}`,
	ms = 30_000,
): Promise<{status: string; blockNumber: string} | null> {
	const deadline = Date.now() + ms;
	while (Date.now() < deadline) {
		const receipt = await rpc<{status: string; blockNumber: string} | null>(
			RPC_URL,
			'eth_getTransactionReceipt',
			[hash],
		).catch(() => null);
		if (receipt) return receipt;
		await new Promise((r) => setTimeout(r, 500));
	}
	return null;
}
