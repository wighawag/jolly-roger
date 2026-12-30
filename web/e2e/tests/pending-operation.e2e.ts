import type {Page, Route} from '@playwright/test';
import {test, expect, describe} from '../fixtures/test';
import {sendWrite} from '../fixtures/contracts-page';

/**
 * The transaction inspector, driven the way a user reaches it.
 *
 * Its unit tests cover the registry's rules; this covers the wiring those rules
 * sit on: a real operation in account data, a real click, a real URL. The
 * symptom it exists to catch is precise, and would pass every unit test: the
 * URL gains `?operation=<id>` and no dialog appears. That was real, and its
 * cause was that SvelteKit's `pushState` deliberately leaves `page.url` on the
 * route the page is showing, so the app read a URL without the param it had
 * just written and closed the overlay it had just opened.
 */
describe('Transaction inspector', () => {
	// Sends transactions, so it takes its own burner account: files run in
	// parallel workers and two sending from the same account race for a nonce.
	test.use({walletAccountIndex: 2});

	// And serially WITHIN the file, for the same reason: `fullyParallel` applies
	// to tests, not just files, so these four would otherwise race each other
	// from that one account. Same rule, same cause, as the demo suite.
	describe.configure({mode: 'serial'});

	/**
	 * Leave an operation in account data and land on the transactions page.
	 *
	 * Two things here are deliberate, and both were learned by watching this fail.
	 *
	 * The WAIT: account data records an operation only once the transaction is
	 * broadcast, so leaving straight after the click abandons the send and the
	 * page has nothing to list. The navbar's pending badge is the app's own signal
	 * that an operation now exists.
	 *
	 * The CLIENT-SIDE navigation: `page.goto` is a full load, and account data is
	 * persisted asynchronously, so a reload immediately after the badge appears
	 * can discard an operation that was only ever in memory. Going through the
	 * menu is both what a user does and what keeps the app alive.
	 *
	 * The send is the main page's write on /contracts (`fixtures/contracts-page.ts`,
	 * which reaches it by a client-side navigation for the same reason), from the
	 * ACCOUNT, the route the suite asserts: on every node, whether or not the app
	 * also posts through a local signer, so a node sets `MAIN_PAGE.write` and
	 * inherits this file.
	 */
	async function submitAndOpenTransactions(page: Page, message: string) {
		await sendWrite(page, message);

		await expect(
			page.locator('[data-testid="pending-operations"]'),
			'an operation should be recorded before leaving the page',
		).toBeVisible({timeout: 30000});

		// SCOPED TO ITS LAYER, as overlays.e2e.ts always has been.
		// `page.getByRole('dialog')` matches every dialog in every layer, and a
		// modal still closing (its dialog in the DOM, `data-state="closed"`) made
		// it a strict-mode violation rather than a wait (found in bomber-world, and
		// in template-commit-reveal before it): the retry then clicked "Open menu"
		// again and TOGGLED the drawer shut. So it opens only while it is shut.
		const drawer = page.locator('#--layer-drawer [role="dialog"]');
		await expect(async () => {
			if (!(await drawer.isVisible().catch(() => false))) {
				await page.getByLabel('Open menu').click();
			}
			await expect(drawer).toBeVisible({timeout: 2000});
		}).toPass({timeout: 30000});
		await drawer.getByRole('link', {name: /your transactions/i}).click();

		await expect(page.getByRole('heading', {name: 'Transactions'})).toBeVisible(
			{timeout: 10000},
		);
	}

	/**
	 * The `source` of every operation this browser has stored.
	 *
	 * Reads storage rather than the DOM, because the point is what SURVIVES: the
	 * replacement path runs against a stored operation, possibly sessions later,
	 * and a value that only ever existed in memory would not be there for it.
	 *
	 * `{$version, data: {operations}}` is synqable's shape, read here without
	 * going through it, exactly as `readStoredOperations` does and with the same
	 * caveat: it is not a public contract. This asserting nothing found is
	 * ambiguous between "the source is missing" and "the shape moved", so if this
	 * ever fails, check the shape before believing the feature is broken. (It
	 * failed that way once already, during the change that added it.)
	 *
	 * `call.source`, not `metadata.tx.source`: the route is a fact about the
	 * DISPATCH, so it sits beside `from` rather than inside what the app says the
	 * transaction means.
	 */
	async function storedTxSources(page: Page): Promise<unknown[]> {
		return page.evaluate(() => {
			type StoredOperation = {call?: {source?: unknown}};
			const found: unknown[] = [];
			for (let i = 0; i < localStorage.length; i++) {
				const key = localStorage.key(i);
				if (!key?.startsWith('__private__')) continue;
				try {
					const blob = JSON.parse(localStorage.getItem(key) ?? '') as {
						data?: {operations?: Record<string, StoredOperation>};
					};
					for (const operation of Object.values(blob?.data?.operations ?? {})) {
						const source = operation?.call?.source;
						if (source !== undefined) found.push(source);
					}
				} catch {
					// Other things share the prefix; only account data parses this way.
				}
			}
			return found;
		});
	}

	/**
	 * Every stored operation, as it sits on disk.
	 *
	 * Same envelope and same caveat as {@link storedTxSources}; this one returns
	 * the whole record because the reload test below is about which FIELDS
	 * survive, not about one of them.
	 */
	async function storedOperations(page: Page): Promise<Record<string, any>[]> {
		return page.evaluate(() => {
			const found: Record<string, any>[] = [];
			for (let i = 0; i < localStorage.length; i++) {
				const key = localStorage.key(i);
				if (!key?.startsWith('__private__')) continue;
				try {
					const blob = JSON.parse(localStorage.getItem(key) ?? '') as {
						data?: {operations?: Record<string, Record<string, any>>};
					};
					found.push(...Object.values(blob?.data?.operations ?? {}));
				} catch {
					// Other things share the prefix; only account data parses this way.
				}
			}
			return found;
		});
	}

	test('opens the inspector and puts the operation in the URL', async ({
		connectedPage,
	}) => {
		const page = connectedPage;
		await submitAndOpenTransactions(page, `Inspect test ${Date.now()}`);

		const inspect = page.getByRole('button', {name: /inspect/i}).first();
		await expect(inspect).toBeVisible({timeout: 30000});
		await inspect.click();

		// Addressable: the operation id is in the URL, which is what makes the
		// inspector survive a reload and the back gesture close it.
		await expect(page).toHaveURL(/[?&]operation=/, {timeout: 10000});

		// And the modal is on screen. The bug was that this did not follow from
		// the URL having changed.
		await expect(page.getByRole('dialog')).toBeVisible({timeout: 10000});
		await expect(
			page.getByRole('dialog').getByText('Pending Transaction'),
		).toBeVisible();
	});

	test('closes on the back gesture, leaving the transactions page', async ({
		connectedPage,
	}) => {
		const page = connectedPage;
		await submitAndOpenTransactions(page, `Back test ${Date.now()}`);

		await page
			.getByRole('button', {name: /inspect/i})
			.first()
			.click();
		await expect(page.getByRole('dialog')).toBeVisible({timeout: 10000});

		await page.goBack();

		await expect(page.getByRole('dialog')).toHaveCount(0);
		// The param goes with it: the overlay is not open, so it is not addressed.
		await expect(page).not.toHaveURL(/[?&]operation=/);
		await expect(
			page.getByRole('heading', {name: 'Transactions'}),
		).toBeVisible();
	});

	test('records WHICH ROUTE signed it, so it can be replaced later', async ({
		connectedPage,
	}) => {
		// THE ONE LINK NOTHING ELSE CHECKS END TO END. `source` is stamped by a
		// thunk handed to the tracker at construction, carried through the
		// broadcast event, and written into account data. Every step is unit-tested
		// and every step is in a different file, so the only thing that proves the
		// chain is joined up is reading it back out of storage after a real send.
		//
		// Without it, replacing a stuck transaction cannot tell which key to reopen,
		// and the transaction stays stuck forever. The failure is silent: the send
		// works, the operation is listed, and nothing looks wrong until somebody
		// needs to unstick one.
		const page = connectedPage;
		await submitAndOpenTransactions(page, `Source test ${Date.now()}`);

		await expect
			.poll(() => storedTxSources(page), {timeout: 15000})
			.not.toHaveLength(0);

		// The route the app connection sends from, with the wallet named so a later
		// reconnection can ask for THAT wallet instead of opening a picker.
		expect((await storedTxSources(page))[0]).toMatchObject({
			route: 'account',
			// The wallet too, not just the route: naming it is what lets a later
			// reconnection reopen THAT wallet instead of raising a picker. Asserting
			// only the route would let `walletIdentityOf` silently return undefined.
			wallet: {name: expect.any(String)},
		});
	});

	/**
	 * THE RELOAD BETWEEN BROADCAST AND INCLUSION, which is the one window where
	 * the stored shape is all there is.
	 *
	 * Everything else in this file exercises an operation that stayed in memory
	 * from the moment it was created. A reload throws that away: the record has
	 * to come back off disk, through the store's load (and its migration), be
	 * projected into a freshly-built observer, and be patched by whatever that
	 * observer then reports. Every one of those steps is new in this change, and
	 * a mistake in any of them is INVISIBLE without the reload, because the
	 * in-memory object papers over the stored one.
	 *
	 * What it pins is the restructure's whole point: the observer's update writes
	 * state and ONLY state. If the wholesale replace ever comes back, the record
	 * that survives the reload loses its source and its calldata, and this fails.
	 */
	test('keeps its dispatch facts across a reload, while the observer updates it', async ({
		connectedPage,
	}) => {
		const page = connectedPage;
		await submitAndOpenTransactions(page, `Reload shape ${Date.now()}`);

		// Wait for the record to actually be on disk: synqable debounces its
		// saves, and reloading before the write tests nothing at all.
		await expect
			.poll(() => storedOperations(page), {timeout: 30_000})
			.not.toHaveLength(0);

		const before = (await storedOperations(page))[0];
		// The new shape, as written by this build.
		expect(before.call?.source).toMatchObject({route: 'account'});
		expect(before.attempts?.length).toBeGreaterThan(0);
		expect(before).not.toHaveProperty('transactionIntent');

		const hash = before.attempts[0].hash;
		const calldata = before.call.data;

		await page.reload();
		await expect(page.getByRole('heading', {name: 'Transactions'})).toBeVisible(
			{
				timeout: 30_000,
			},
		);

		// The observer, rebuilt from storage, reaches a verdict on it. Included is
		// the expected end state on a local chain; the operation is REMOVED once
		// that is final, so "gone" is also a pass, and both prove the projection
		// fed after a reload was one the observer could act on.
		await expect
			.poll(
				async () => {
					const operations = await storedOperations(page);
					if (operations.length === 0) return 'gone';
					return operations[0].state?.inclusion ?? 'none';
				},
				{timeout: 60_000},
			)
			.toMatch(/Included|gone/);

		// AND THE DISPATCH FACTS ARE STILL THERE, if the record still is. This is
		// the assertion the deleted merge would break: the observer never had the
		// source or the calldata, so an update that rebuilt the record from the
		// observer's own transactions would have dropped both.
		const after = await storedOperations(page);
		if (after.length > 0) {
			expect(after[0].call.source).toMatchObject({route: 'account'});
			expect(after[0].call.data).toBe(calldata);
			expect(after[0].attempts[0].hash).toBe(hash);
			expect(after[0].attempts[0].gasParameters).toBeDefined();
			// And the metadata is still only what the transaction means.
			expect(after[0].metadata).not.toHaveProperty('tx');
			expect(after[0].metadata).not.toHaveProperty('operationId');
		}
	});

	/**
	 * A NODE THAT HAS NOT HEARD OF IT YET, as one of a public RPC's many may not
	 * for some seconds: every place that shows the transaction says it is waited
	 * for, and none that it is missing (`#lib/account/not-found-yet.js`).
	 */
	test('is pending while the node has not heard of it yet', async ({
		connectedPage,
	}) => {
		const page = connectedPage;
		const unheardOf = async (route: Route) => {
			let body: {id?: unknown; method?: string} | undefined;
			try {
				body = route.request().postDataJSON();
			} catch {
				return route.fallback();
			}
			if (body?.method !== 'eth_getTransactionByHash') return route.fallback();
			return route.fulfill({
				json: {jsonrpc: '2.0', id: body.id, result: null},
				headers: {'access-control-allow-origin': '*'},
			});
		};
		await page.route('**/*', unheardOf);
		await submitAndOpenTransactions(page, `Just sent ${Date.now()}`);
		await expect
			.poll(async () => (await storedOperations(page))[0]?.state?.inclusion, {
				message: 'the observer should have looked, and found nothing',
				timeout: 30_000,
			})
			.toBe('NotFound');

		await expect(page.getByText('Pending', {exact: true})).toBeVisible();
		await page
			.getByRole('button', {name: /inspect/i})
			.first()
			.click();
		await expect(
			page.getByRole('dialog').getByText('Pending Transaction'),
		).toBeVisible({timeout: 10_000});
		await expect(page.getByText(/not ?found/i)).toHaveCount(0);

		await page.unroute('**/*', unheardOf);
		await expect(page.getByRole('dialog')).toContainText(
			/Included|finalized successfully/,
			{timeout: 30_000},
		);
	});

	test('survives a reload, because it is in the URL', async ({
		connectedPage,
	}) => {
		const page = connectedPage;
		await submitAndOpenTransactions(page, `Reload test ${Date.now()}`);

		await page
			.getByRole('button', {name: /inspect/i})
			.first()
			.click();
		await expect(page.getByRole('dialog')).toBeVisible({timeout: 10000});

		const addressed = page.url();
		const operationId = new URL(addressed).searchParams.get('operation');
		expect(operationId, 'the inspector addresses an operation').toBeTruthy();

		// Account data is persisted asynchronously, so reloading the instant the
		// dialog appears can discard an operation that was still only in memory,
		// and the inspector then correctly reports it as gone. Wait for the write
		// first: this test is about the URL surviving a reload, not about racing
		// storage.
		await expect
			.poll(
				async () =>
					page.evaluate((id) => {
						for (let i = 0; i < localStorage.length; i++) {
							const key = localStorage.key(i);
							if (key && (localStorage.getItem(key) ?? '').includes(id)) {
								return true;
							}
						}
						return false;
					}, operationId as string),
				{timeout: 15000},
			)
			.toBe(true);

		await page.goto(addressed);

		// The OPERATION is back, not merely some dialog: a cleared or unknown
		// operation now renders its own dialog too, so asserting on the dialog
		// alone would pass for the failure this test exists to catch.
		await expect(
			page.getByRole('dialog').getByText('Pending Transaction'),
		).toBeVisible({timeout: 30000});
	});

	/**
	 * RESUBMIT AND CANCEL, AGAINST A NODE THAT STILL HOLDS THE ORIGINAL.
	 *
	 * That is the only time these buttons do anything, and the only time a node
	 * judges the new fee: it keeps the waiting transaction unless the replacement
	 * raises both fee fields by a real margin (10% on hardhat). Cancel used to
	 * raise by 1 wei and was refused, which no unit test could see.
	 *
	 * HELD BY A GAP, NOT BY A RACE WITH THE NEXT BLOCK. The page is told the
	 * account's next nonce is one higher than it is, so what the app sends waits
	 * in the node's pool for the missing one, for as long as the test needs, and
	 * the node judges a replacement there by the same rule. `release` sends the
	 * missing transaction, and both go through. Only this account waits: the
	 * chain, which every suite shares, keeps its blocks.
	 *
	 * It takes a node reached over the page's network, one call per request, as
	 * the e2e run's is. `heldNonce` is checked, so a node that is not fails there.
	 *
	 * And a node that mines on a timer. One that mines each transaction as it
	 * arrives (hardhat's automine, which an app may choose) keeps no pool: it
	 * refuses a nonce ahead of the next, and has nothing to replace. These two are
	 * skipped there.
	 */
	type Rpc = <T>(method: string, params: unknown[]) => Promise<T>;
	const rpcOf =
		(page: Page): Rpc =>
		(method, params) =>
			page.evaluate(
				([method, params]) =>
					(globalThis as any).context.connection.provider.request({
						method,
						params,
					}),
				[method, params] as const,
			);

	async function holdAccount(
		page: Page,
	): Promise<{heldNonce: number; release: () => Promise<void>}> {
		// The account the app sends from, which is not the wallet's first one.
		const from = await page.evaluate(() => {
			let state: {address?: string} | undefined;
			(globalThis as any).context.accountExecutor.subscribe(
				(value: {address?: string}) => (state = value),
			)();
			return state?.address;
		});
		const nonce = await rpcOf(page)<string>('eth_getTransactionCount', [
			from,
			'latest',
		]);

		const countRequests = (route: Route) => {
			const request = route.request();
			if (!request.postData()?.includes('"eth_getTransactionCount"')) {
				return route.fallback();
			}
			const body = request.postDataJSON();
			return route.fulfill({
				json: {
					jsonrpc: '2.0',
					id: body.id,
					result: `0x${(BigInt(nonce) + 1n).toString(16)}`,
				},
				headers: {'access-control-allow-origin': '*'},
			});
		};
		await page.route('**/*', countRequests);

		return {
			heldNonce: Number(nonce) + 1,
			release: async () => {
				await page.unroute('**/*', countRequests);
				await rpcOf(page)('eth_sendTransaction', [
					{from, to: from, value: '0x0', nonce},
				]);
			},
		};
	}

	/** Hardhat's and anvil's own question; a node that has no answer has a pool. */
	const minesAtOnce = (page: Page) =>
		rpcOf(page)<boolean>('hardhat_getAutomine', []).catch(() => false);

	/** Send a write that stays in the pool, and open the inspector on it. */
	async function inspectHeldOperation(page: Page, message: string) {
		test.skip(
			await minesAtOnce(page),
			'this node mines each transaction at once, so none ever waits',
		);
		const {heldNonce, release} = await holdAccount(page);
		await submitAndOpenTransactions(page, message);
		await page
			.getByRole('button', {name: /inspect/i})
			.first()
			.click();
		await expect(
			page.getByRole('dialog').getByText('Pending Transaction'),
		).toBeVisible({timeout: 10000});
		await expect
			.poll(() => storedOperations(page), {timeout: 30_000})
			.toHaveLength(1);
		const attempt = (await storedOperations(page))[0].attempts[0];
		expect(attempt.nonce, 'the operation should wait behind the gap').toBe(
			heldNonce,
		);
		return {release, original: attempt.hash as string};
	}

	const receiptStatus = async (page: Page, hash: string) =>
		(
			await rpcOf(page)<{status: string} | null>('eth_getTransactionReceipt', [
				hash,
			])
		)?.status ?? 'none';

	test('Cancel replaces a waiting transaction, as its own operation', async ({
		connectedPage,
	}) => {
		const page = connectedPage;
		const {release, original} = await inspectHeldOperation(
			page,
			`Cancel test ${Date.now()}`,
		);

		await page.getByRole('button', {name: 'Cancel Transaction'}).click();
		await page
			.getByRole('dialog')
			.filter({hasText: 'with the same nonce'})
			.getByRole('button', {name: 'Cancel Transaction'})
			.click();

		// The dialogs close on a send the node accepted, and stay, with the reason,
		// on one it refused.
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect
			.poll(() => storedOperations(page), {timeout: 30_000})
			.toHaveLength(2);
		const cancel = (await storedOperations(page)).find(
			(operation) => operation.attempts[0].hash !== original,
		)!;
		expect(cancel.metadata.name).toBe('Cancel Transaction');

		await release();
		await expect
			.poll(() => receiptStatus(page, cancel.attempts[0].hash), {
				timeout: 30_000,
			})
			.toBe('0x1');
		expect(await receiptStatus(page, original)).toBe('none');
	});

	test('Resubmit replaces a waiting transaction, within its operation', async ({
		connectedPage,
	}) => {
		const page = connectedPage;
		const {release, original} = await inspectHeldOperation(
			page,
			`Resubmit test ${Date.now()}`,
		);

		await page.getByRole('button', {name: 'Resubmit'}).click();
		await page
			.getByRole('dialog')
			.filter({hasText: 'Select gas price'})
			.getByRole('button', {name: 'Resubmit'})
			.click();

		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect
			.poll(
				async () =>
					(await storedOperations(page)).map((o) => o.attempts.length),
				{timeout: 30_000},
			)
			.toEqual([2]);
		const replacement = (await storedOperations(page))[0].attempts.find(
			(attempt: {hash: string}) => attempt.hash !== original,
		).hash as string;

		await release();
		await expect
			.poll(() => receiptStatus(page, replacement), {timeout: 30_000})
			.toBe('0x1');
		expect(await receiptStatus(page, original)).toBe('none');
	});
});
