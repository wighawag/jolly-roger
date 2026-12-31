import type {Page} from '@playwright/test';
import {test, expect, describe} from '../fixtures/test';
import {executeButton, fillWrite, openWrite} from '../fixtures/contracts-page';

/**
 * A PLAYER WHO JUST JUMPS IN (`PUBLIC_AUTO_ACCOUNT`, src/lib/core/auto-account):
 * a browser that has nothing opens the app and sends, and is asked for nothing.
 *
 * Runs only as its own project, on a build made with the setting
 * (`pnpm test:e2e:auto-account`, see playwright.config.ts): it is read when the
 * app is built, so the default run, which leaves it empty, cannot reach it.
 *
 * The faucet is answered here rather than run: what it does is one transfer,
 * and a test has to say when it gives, when it refuses, and count.
 */

const RPC_URL = process.env.E2E_RPC_URL ?? 'http://127.0.0.1:8545';
/**
 * What the account sends to be made ready: one transaction, which registers this
 * browser's key and gives it gas (src/lib/ui/delegation/play-key.ts).
 */
const SETUP = 1;
const sent = (writes: number) => `0x${(SETUP + writes).toString(16)}`;

const FAUCET_URL = process.env.PUBLIC_FAUCET_API!;

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
	const response = await fetch(RPC_URL, {
		method: 'POST',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
	});
	const body = (await response.json()) as {result: T; error?: unknown};
	if (body.error) throw new Error(JSON.stringify(body.error));
	return body.result;
}

type Faucet = {claims: string[]; refuses: boolean};

/** A faucet that gives 1 ETH to whoever asks, or says no. */
async function answerFaucet(page: Page): Promise<Faucet> {
	const faucet: Faucet = {claims: [], refuses: false};
	await page.route(`${FAUCET_URL}/**`, async (route) => {
		const {address} = route.request().postDataJSON() as {address: string};
		faucet.claims.push(address);
		const headers = {'access-control-allow-origin': '*'};
		if (faucet.refuses)
			return route.fulfill({status: 429, headers, json: {error: 'too soon'}});
		const [from] = await rpc<string[]>('eth_accounts', []);
		const txHash = await rpc('eth_sendTransaction', [
			{from, to: address, value: '0xde0b6b3a7640000'},
		]);
		return route.fulfill({headers, json: {txHash}});
	});
	return faucet;
}

/** Notes every dialog that opens, however briefly. */
async function watchDialogs(page: Page): Promise<() => Promise<string[]>> {
	await page.addInitScript(() => {
		const seen: string[] = ((globalThis as any).dialogsSeen = []);
		new MutationObserver(() => {
			for (const dialog of document.querySelectorAll('[role="dialog"]')) {
				const text = (dialog.textContent ?? '').trim().slice(0, 80);
				if (!seen.includes(text)) seen.push(text);
			}
		}).observe(document, {childList: true, subtree: true});
	});
	return () => page.evaluate(() => (globalThis as any).dialogsSeen);
}

/** The app's context, once it is there: what the app itself says. */
async function facts(page: Page) {
	await page.waitForFunction(() => !!(globalThis as any).context);
	return page.evaluate(() => {
		const {context} = globalThis as any;
		const read = (store: any) => {
			let value: any;
			store.subscribe((v: any) => (value = v))();
			return value;
		};
		return {
			account: read(context.account) as `0x${string}` | undefined,
			key: read(context.signerExecutor).address as `0x${string}` | undefined,
			auto: read(context.autoAccount) as {step: string; error?: string},
			operations: Object.keys(
				read(context.accountData.watchField('operations')) ?? {},
			).length,
		};
	});
}

async function send(page: Page, label: string) {
	await openWrite(page);
	await fillWrite(page, label);
	await executeButton(page).click();
}

describe('an account given to the player', () => {
	test('a fresh browser sends, with no dialog and one claim, and stays that player', async ({
		page,
	}) => {
		const faucet = await answerFaucet(page);
		const dialogs = await watchDialogs(page);

		await send(page, `jumped in ${Date.now()}`);
		await expect
			.poll(async () => (await facts(page)).operations, {timeout: 30_000})
			.toBe(SETUP + 1);
		const {account, auto} = await facts(page);
		expect(auto).toEqual({step: 'ready'});
		expect(faucet.claims).toEqual([account]);
		await expect
			.poll(() => rpc('eth_getTransactionCount', [account, 'latest']))
			.toBe(sent(1));
		expect(await dialogs()).toEqual([]);

		// a reload is the same player, who has their gas
		await page.reload();
		await expect.poll(async () => (await facts(page)).account).toBe(account);
		await send(page, `again ${Date.now()}`);
		await expect
			.poll(() => rpc('eth_getTransactionCount', [account, 'latest']), {
				timeout: 30_000,
			})
			.toBe(sent(2));
		expect(faucet.claims).toHaveLength(1);
		expect(await dialogs()).toEqual([]);
	});

	test('one who runs out of gas gets more, with no dialog', async ({page}) => {
		const faucet = await answerFaucet(page);
		const dialogs = await watchDialogs(page);
		await send(page, `first ${Date.now()}`);
		await expect
			.poll(async () => (await facts(page)).operations, {timeout: 30_000})
			.toBe(SETUP + 1);
		const {account} = await facts(page);

		// mined first: the node drops a waiting transaction whose sender is emptied
		await expect
			.poll(() => rpc('eth_getTransactionCount', [account, 'latest']), {
				timeout: 30_000,
			})
			.toBe(sent(1));
		await rpc('hardhat_setBalance', [account, '0x0']);
		await fillWrite(page, `second ${Date.now()}`);
		await executeButton(page).click();
		await expect
			.poll(() => rpc('eth_getTransactionCount', [account, 'latest']), {
				timeout: 30_000,
			})
			.toBe(sent(2));
		expect(faucet.claims).toEqual([account, account]);
		expect(await dialogs()).toEqual([]);
	});

	test('a faucet that gives nothing is said on the page, in plain words', async ({
		page,
	}) => {
		test.setTimeout(90_000);
		const faucet = await answerFaucet(page);
		faucet.refuses = true;
		await send(page, `refused ${Date.now()}`);
		await expect(
			page.getByText(/your account could not be made ready/i).first(),
		).toBeVisible({timeout: 60_000});
		expect((await facts(page)).auto.step).toBe('idle');

		// and it works once the faucet does
		faucet.refuses = false;
		await executeButton(page).click();
		await expect
			.poll(async () => (await facts(page)).operations, {timeout: 30_000})
			.toBe(SETUP + 1);
	});

	test('a greeting goes out by the browser’s key, on the first press, with no dialog', async ({
		page,
	}) => {
		const faucet = await answerFaucet(page);
		const dialogs = await watchDialogs(page);
		await page.goto('/demo/');
		for (const [i, greeting] of ['one', 'two'].entries()) {
			const text = `by the key ${greeting} ${Date.now()}`;
			await page.getByPlaceholder('Enter your greeting...').fill(text);
			const button = page.getByRole('button', {name: /send/i});
			await expect(button).toBeEnabled({timeout: 30_000});
			await button.click();
			const {account, key} = await expect
				.poll(async () => (await facts(page)).key, {timeout: 30_000})
				.toBeTruthy()
				.then(() => facts(page));
			await expect
				.poll(() => rpc('eth_getTransactionCount', [key, 'latest']), {
					timeout: 30_000,
				})
				.toBe(`0x${i + 1}`);
			await expect(page.getByText(text).first()).toBeVisible();
			// the account registered it, and sent nothing else
			expect(await rpc('eth_getTransactionCount', [account, 'latest'])).toBe(
				sent(0),
			);
			expect(faucet.claims).toEqual([account]);
			expect(await dialogs()).toEqual([]);
			// the second after a reload: the same player and key, asked nothing
			await page.reload();
			await expect
				.poll(async () => (await facts(page)).account, {timeout: 30_000})
				.toBe(account);
		}
	});

	test('a key out of gas gets more, with no dialog', async ({page}) => {
		const faucet = await answerFaucet(page);
		const dialogs = await watchDialogs(page);
		await page.goto('/demo/');
		const input = page.getByPlaceholder('Enter your greeting...');
		const button = page.getByRole('button', {name: /send/i});
		const post = async (n: number) => {
			await input.fill(`key ${n} ${Date.now()}`);
			await expect(button).toBeEnabled({timeout: 30_000});
			await button.click();
			await expect
				.poll(
					async () => {
						const {key} = await facts(page);
						return key && rpc('eth_getTransactionCount', [key, 'latest']);
					},
					{timeout: 30_000},
				)
				.toBe(`0x${n}`);
		};
		await post(1);
		const {account, key} = await facts(page);
		await rpc('hardhat_setBalance', [key, '0x0']);
		await post(2);
		// from the account it was given with, not from the faucet
		expect(faucet.claims).toEqual([account]);
		expect(await dialogs()).toEqual([]);
	});

	test('goes on in a second browser by their private link, and back', async ({
		page,
		browser,
	}) => {
		const copyLink = async (from: Page) => {
			await from.getByRole('button', {name: 'Open menu'}).click();
			await from.getByTestId('device-link-open').click();
			await from.getByTestId('device-link-copy').click();
			await expect(from.getByText(/^Copied/)).toBeVisible();
			// asserted by its shape alone: it is a key, and a failure prints it
			const link = await from.evaluate(() => navigator.clipboard.readText());
			expect(/^http[^#?]*\/contracts\/#private=[\w-]{22}$/.test(link)).toBe(
				true,
			);
			return link;
		};
		const connect = async (at: Page) => {
			await at.goto('/contracts/');
			await at
				.getByRole('button', {name: /^connect$/i})
				.first()
				.click();
			await expect(at.getByTestId('wallet-status')).toHaveAttribute(
				'data-connected',
				'true',
			);
			return (await facts(at)).account!;
		};
		/** Who plays there, once the page has opened itself again if it does. */
		const player = (at: Page) =>
			expect.poll(
				async () => (await facts(at).catch(() => undefined))?.account,
				{timeout: 30_000},
			);
		await page
			.context()
			.grantPermissions(['clipboard-read', 'clipboard-write']);
		const first = await connect(page);
		const link = await copyLink(page);

		// a browser where nobody has played is that player at once
		const second = await (await browser.newContext()).newPage();
		await second.goto(link);
		await player(second).toBe(first);
		expect(new URL(second.url()).hash).toBe('');
		await expect(second.getByRole('dialog')).toHaveCount(0);

		// one where somebody else plays asks first
		const third = await (await browser.newContext()).newPage();
		const theirs = await connect(third);
		expect(theirs).not.toBe(first);
		await third.goto('/');
		await player(third).toBe(theirs);
		await third.goto(link);
		await expect(third.getByTestId('device-link-asks')).toBeVisible();
		expect(new URL(third.url()).hash).toBe('');
		await third.getByRole('button', {name: 'Stay as I am'}).click();
		await player(third).toBe(theirs);
		// in the tab as it is: only the fragment changes, and nothing loads
		await third.evaluate((to) => void (location.href = to), link);
		await third.getByTestId('device-link-accept').click();
		await player(third).toBe(first);
		expect(new URL(third.url()).hash).toBe('');

		// and back to the one it had, who was kept
		await third.getByRole('button', {name: 'Open menu'}).click();
		await third.getByTestId('device-link-open').click();
		await third.getByTestId('device-link-other').click();
		await player(third).toBe(theirs);
		await third.reload();
		await player(third).toBe(theirs);

		// a tab that was open before anybody played takes the player another brought
		const fresh = await browser.newContext();
		const early = await fresh.newPage();
		await early.goto('/contracts/');
		await expect(
			early.getByRole('button', {name: /^connect$/i}).first(),
		).toBeEnabled();
		const late = await fresh.newPage();
		await late.goto(link);
		await player(late).toBe(first);
		await early.bringToFront();
		await early
			.getByRole('button', {name: /^connect$/i})
			.first()
			.click();
		await player(early).toBe(first);
		await late.reload();
		await player(late).toBe(first);
		await fresh.close();

		// a link that lost a part opens nobody
		await third.goto(link.slice(0, -1));
		await expect(third.getByTestId('device-link-broken')).toBeVisible();
		await player(third).toBe(theirs);
		await third.context().close();
		await second.context().close();
	});

	test('the Connect button connects, and asks no faucet', async ({page}) => {
		const faucet = await answerFaucet(page);
		const dialogs = await watchDialogs(page);
		await page.goto('/contracts/');
		await page
			.getByRole('button', {name: /^connect$/i})
			.first()
			.click();
		await expect(page.getByTestId('wallet-status')).toHaveAttribute(
			'data-connected',
			'true',
		);
		expect(faucet.claims).toEqual([]);
		expect(await dialogs()).toEqual([]);
	});
});
