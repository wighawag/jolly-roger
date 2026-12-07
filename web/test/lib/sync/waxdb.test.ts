import {describe, it, expect, beforeAll, afterAll, vi} from 'vitest';
import {spawn, type ChildProcess} from 'node:child_process';
import {createServer} from 'node:net';
import path from 'node:path';
import {writable} from 'svelte/store';
import {createAccountData} from '../../../src/lib/account/AccountData';
import {
	accountDataNamespace,
	createWaxdbSync,
} from '../../../src/lib/sync/waxdb';
import {
	ALICE,
	SCOPE,
	controlledStorage,
	deployments,
	trackedTransaction,
} from '../account/account-data-harness';

/**
 * `with/sync`: the account data synced through waxdb. Run against the waxdb
 * CLI the dev layout runs (`pnpm --filter ./web waxdb`), on a free port and
 * in memory: the same protocol as a deployment.
 */

describe('accountDataNamespace', () => {
	const scope = {
		chainId: 31337,
		genesisHash: '0xAbC0',
		scopeAddress: '0x9FE46736679d2D9a65F0992F2272dE9f3c7fa6e0' as const,
	};

	it('is the app, then the deployment the data is of, in waxdb charset', () => {
		expect(accountDataNamespace('Jolly Roger', scope)).toBe(
			'jolly-roger.account-data.31337.0xabc0.0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0',
		);
	});

	it('turns every character outside [a-z0-9-] of the name into a dash, one for one, dots included', () => {
		expect(accountDataNamespace('Bomber.world', scope)).toMatch(
			/^bomber-world\.account-data\./,
		);
		expect(accountDataNamespace(' Duel in the Dark!', scope)).toMatch(
			/^-duel-in-the-dark-\.account-data\./,
		);
		expect(accountDataNamespace('x'.repeat(80), scope)).toMatch(
			/^x{64}\.account-data\./,
		);
	});

	it('stays in waxdb charset with no genesis hash or no name', () => {
		const namespace = accountDataNamespace('', {
			...scope,
			genesisHash: undefined,
		});
		expect(namespace).toBe(
			'app.account-data.31337.none.0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0',
		);
		expect(namespace).toMatch(/^[a-z0-9_-][a-z0-9._-]{0,254}$/);
	});
});

async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			server.close(() =>
				typeof address === 'object' && address
					? resolve(address.port)
					: reject(new Error('no port')),
			);
		});
	});
}

describe('two devices of one account, through a local waxdb', () => {
	let waxdb: ChildProcess | undefined;
	let endpoint = '';

	beforeAll(async () => {
		const port = await freePort();
		endpoint = `http://127.0.0.1:${port}`;
		let stderr = '';
		let failed: Error | undefined;
		waxdb = spawn(
			path.resolve('node_modules/.bin/waxdb'),
			['--port', String(port), '--db', ':memory:'],
			// Its own process group, so afterAll stops it and anything it spawned.
			{stdio: ['ignore', 'ignore', 'pipe'], detached: true},
		);
		waxdb.stderr?.on('data', (chunk) => (stderr += String(chunk)));
		waxdb.once('error', (error) => (failed = error));
		waxdb.once('exit', (code) => {
			failed ??= new Error(`waxdb exited (${code}): ${stderr}`);
		});
		await vi.waitFor(
			async () => {
				if (failed) throw failed;
				// Any answer means it listens; a read without a token is refused.
				await fetch(endpoint);
			},
			{timeout: 15_000, interval: 100},
		);
		if (failed) throw failed;
	}, 20_000);

	afterAll(() => {
		if (!waxdb?.pid || waxdb.exitCode !== null) return;
		try {
			process.kill(-waxdb.pid, 'SIGTERM');
		} catch {
			// Already gone.
		}
	});

	const SECRET = `0x${'5e'.repeat(32)}` as const;
	const OTHER = `0x${'0f'.repeat(32)}` as const;

	function device(secret: `0x${string}`) {
		const sync = createWaxdbSync({
			endpoint,
			name: 'Jolly Roger',
			options: {debounceMs: 0, intervalMs: 0, retryBackoffMs: 200},
		});
		const accountData = createAccountData({
			accountStore: writable({owner: ALICE, privateKey: secret}),
			deployments,
			// The real clock: operation ids and sync counters come from it, and
			// two devices writing at one fixed instant would name their
			// operations alike.
			clock: {now: () => Date.now()} as never,
			scopeAddress: SCOPE,
			storageAdapter: controlledStorage().adapter,
			sync,
		});
		const stop = accountData.subscribe(() => {});
		return {accountData, stop};
	}

	const count = (d: ReturnType<typeof device>) =>
		Object.keys(d.accountData.read()?.operations ?? {}).length;

	it('converge both ways, and another secret reads nothing', async () => {
		const a = device(SECRET);
		const b = device(SECRET);
		const stranger = device(OTHER);
		try {
			await a.accountData.ready();
			a.accountData.addOperationFromTrackedTransaction(
				trackedTransaction(ALICE, 1),
			);
			await a.accountData.get()!.syncNow();

			await b.accountData.ready();
			await vi.waitFor(
				async () => {
					await b.accountData.get()!.syncNow();
					expect(count(b)).toBe(1);
				},
				{timeout: 10_000, interval: 300},
			);

			b.accountData.addOperationFromTrackedTransaction(
				trackedTransaction(ALICE, 2),
			);
			await vi.waitFor(
				async () => {
					await b.accountData.get()!.syncNow();
					await a.accountData.get()!.syncNow();
					expect(count(a)).toBe(2);
				},
				{timeout: 15_000, interval: 500},
			);

			await stranger.accountData.ready();
			await stranger.accountData.get()!.syncNow();
			expect(count(stranger)).toBe(0);
		} finally {
			a.stop();
			b.stop();
			stranger.stop();
		}
	}, 40_000);
});
