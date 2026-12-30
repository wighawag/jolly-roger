import 'fake-indexeddb/auto';
import {describe, it, expect, afterEach, vi} from 'vitest';
import {get} from 'svelte/store';
import type {EmbeddedWorld} from '#lib/embedded/index.js';
import {createIndexedDBDeploymentStore} from '@rocketh/web';
import {isEmbeddedChainId, mintChainId} from '#lib/embedded/chain-id.js';
import {
	connectTheWorld,
	createOfflineBoot,
	openOfflineWorld,
	UnrestorableWorldError,
	type OfflineWorldDeployment,
} from '#lib/offline-world.js';
import {privateKeyToAccount} from 'viem/accounts';
import {
	createIndexedDBPersistence,
	createNode,
	type SerializedState,
} from 'webevm';
import {EMBEDDED_HARDFORK, STATE_HISTORY_BLOCKS} from '#lib/embedded/node.js';
import * as appWorld from '#app-specific/test-world';
import {
	config,
	extensions,
	APP_SCRIPTS,
	APP_CONTRACT,
} from '#app-specific/test-world';

// No `.svelte.` infix: the `server` project, in node, which has no `Worker`, so
// the world's node runs on this thread and persists in `fake-indexeddb`. That
// is the same opener a browser runs, with the same databases, minus the Worker
// (whose own behaviour `offline-node.test.ts` pins).

// THE DEPLOYER AND THE ADMIN, both funded, as `embedded/world.test.ts` deploys:
// the two named accounts a deploy config of this tree declares. A descendant's
// `APP_SCRIPTS` (`#app-specific/test-world`) may need either (template-commit-reveal's game
// is owned by its admin), and a world of the deployer alone leaves the admin
// unresolved there.
//
// A DESCENDANT WHOSE DEPLOY NAMES OTHER ACCOUNTS exports `APP_ACCOUNTS` from
// `#app-specific/test-world` (named account to private key), and the world deploys as
// those, each funded: the world's accounts REPLACE the config's
// (`#lib/embedded/deploy.js`), so an account its scripts name and this list does
// not is unresolved (stratagems' `tokensBeneficiary`, found by K2c). Optional,
// so a node whose deploy needs only these two exports nothing more.
const DEPLOYER =
	'0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;
const ADMIN =
	'0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as const;

const ACCOUNTS: Record<string, `0x${string}`> = (
	appWorld as {APP_ACCOUNTS?: Record<string, `0x${string}`>}
).APP_ACCOUNTS ?? {deployer: DEPLOYER, admin: ADMIN};

const DEPLOYMENT: OfflineWorldDeployment = {
	rocketh: {config, extensions},
	scripts: APP_SCRIPTS,
	accounts: ACCOUNTS,
	initialBalances: Object.fromEntries(
		Object.values(ACCOUNTS).map((key) => [
			privateKeyToAccount(key).address,
			10n ** 24n,
		]),
	),
};

/** A browser's `localStorage`, as much of it as the opener uses. */
function memoryStorage() {
	const items = new Map<string, string>();
	return {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		items,
	};
}

const opened: EmbeddedWorld[] = [];
afterEach(async () => {
	for (const world of opened.splice(0)) await world.dispose().catch(() => {});
});

async function open(params: {
	storage: ReturnType<typeof memoryStorage>;
	key: string;
	steps?: string[];
	provisioned?: number[];
}) {
	const world = await openOfflineWorld({
		chainIdKey: params.key,
		storage: params.storage,
		deployment: DEPLOYMENT,
		// The deploy config's own properties, of which the opener keeps all but
		// those an in-tab chain always overrides.
		chainProperties: {
			averageBlockTimeMs: 12000,
			finality: 3,
			blocksOnDemand: true,
			gameUnit: 7,
		},
		onStep: (what) => params.steps?.push(what),
		provision: async ({chainId}) => {
			params.provisioned?.push(chainId);
		},
	});
	opened.push(world);
	return world;
}

async function blockNumber(world: EmbeddedWorld) {
	return BigInt(
		(await world.provider.request({method: 'eth_blockNumber'})) as string,
	);
}

/** The hash of the block at `number`: the same only on the same chain. */
async function blockHash(world: EmbeddedWorld, number: bigint) {
	const block = (await world.provider.request({
		method: 'eth_getBlockByNumber',
		params: [`0x${number.toString(16)}`, false],
	} as never)) as {hash: string} | null;
	return block?.hash;
}

/** Dispose of a world before opening it again, as a reload does. */
async function close(world: EmbeddedWorld) {
	opened.splice(opened.indexOf(world), 1);
	await world.dispose();
}

// These tests build whole chains and deploy the app on each: 2 to 3 s for the
// longest here, and 4 to 5.5 s in a game with more to deploy, on a CI runner,
// where vitest's 5 s failed a test that was only slow.
vi.setConfig({testTimeout: 30_000});

describe('openOfflineWorld', () => {
	it('mints a chain id, remembers it under the given key, and deploys there', async () => {
		const storage = memoryStorage();
		const steps: string[] = [];
		const provisioned: number[] = [];
		const world = await open({
			storage,
			key: 'offline-world-test:first',
			steps,
			provisioned,
		});

		expect(isEmbeddedChainId(world.chainId)).toBe(true);
		expect(storage.items.get('offline-world-test:first')).toBe(
			String(world.chainId),
		);
		expect(world.deployments.get().chain.id).toBe(world.chainId);
		expect(world.deployments.get().chain.name).toBe('Offline');
		expect(world.deployments.get().chain.properties).toEqual({
			gameUnit: 7,
			averageBlockTimeMs: 1000,
			finality: 0,
			blocksOnDemand: false,
		});
		const address = world.deployments.get().contracts[APP_CONTRACT].address;
		const code = await world.provider.request({
			method: 'eth_getCode',
			params: [address, 'latest'],
		});
		expect(code).not.toBe('0x');
		// The provision hook is told the id, which the mechanism's own hook is not.
		expect(provisioned).toEqual([world.chainId]);
		expect(steps[0]).toBe('starting a chain in this tab');
	});

	it('restores the remembered world on a second open, deploying nothing again', async () => {
		const storage = memoryStorage();
		const first = await open({storage, key: 'offline-world-test:restore'});
		const address = first.deployments.get().contracts[APP_CONTRACT].address;
		const head = await blockNumber(first);
		expect(head).toBeGreaterThan(0n);
		const headHash = await blockHash(first, head);
		await close(first);

		const steps: string[] = [];
		const again = await open({
			storage,
			key: 'offline-world-test:restore',
			steps,
		});
		expect(again.chainId).toBe(first.chainId);
		expect(again.deployments.get().contracts[APP_CONTRACT].address).toBe(
			address,
		);
		// The same chain, not a second deploy on a fresh one: the block the first
		// open ended on is still there, and nothing went back. Not the height
		// itself, since a deploy script may send on every run by design
		// (stratagems' generator update, found by K2c), which grows the restored
		// chain by a block.
		expect(await blockNumber(again)).toBeGreaterThanOrEqual(head);
		expect(await blockHash(again, head)).toBe(headHash);
		expect(steps).not.toContain('starting a fresh chain');
	});

	it('refuses an incoherent restore: a new id, remembered, and a fresh deploy', async () => {
		// Records that outlive their chain, the restore the opener must not trust:
		// this browser remembers a world whose deployment store holds a record
		// and whose chain has no block beyond genesis.
		const storage = memoryStorage();
		const remembered = mintChainId();
		storage.setItem('offline-world-test:incoherent', String(remembered));
		const records = await createIndexedDBDeploymentStore({
			db: `offline-world-deployments:${remembered}`,
		});
		await records.writeFile(
			'deployments',
			'offline',
			`${APP_CONTRACT}.json`,
			'{}',
		);
		const first = {chainId: remembered};

		const steps: string[] = [];
		const provisioned: number[] = [];
		const again = await open({
			storage,
			key: 'offline-world-test:incoherent',
			steps,
			provisioned,
		});
		expect(again.chainId).not.toBe(first.chainId);
		expect(isEmbeddedChainId(again.chainId)).toBe(true);
		expect(storage.items.get('offline-world-test:incoherent')).toBe(
			String(again.chainId),
		);
		expect(steps).toContain('starting a fresh chain');
		expect(provisioned).toEqual([again.chainId]);
		const address = again.deployments.get().contracts[APP_CONTRACT].address;
		expect(
			await again.provider.request({
				method: 'eth_getCode',
				params: [address, 'latest'],
			}),
		).not.toBe('0x');
	});
});

describe('openOfflineWorld across webevm versions', () => {
	// What each world's chain is persisted under, a wire (`#lib/offline-world.js`).
	const chainDb = (chainId: number) => `offline-world-chain:${chainId}`;

	async function codeAt(world: EmbeddedWorld) {
		const address = world.deployments.get().contracts[APP_CONTRACT].address;
		return world.provider.request({
			method: 'eth_getCode',
			params: [address, 'latest'],
		});
	}

	it('tells the player a world saved on another fork cannot be restored, and replaces nothing', async () => {
		// What webevm 0.9 left in a returning player's browser: the whole chain as
		// ONE untagged dump, no log after it, and no `hardfork` field (every node
		// then ran Cancun, which webevm assumes of such a dump). Not kept since
		// 0.11 (decided 2026-12-15), but the player is told, not handed a new
		// world: the same as for any future move of EMBEDDED_HARDFORK.
		const storage = memoryStorage();
		const key = 'offline-world-test:saved-by-0.9';
		const first = await open({storage, key});
		await close(first);
		const db = chainDb(first.chainId);
		const reader = await createNode({
			chainId: first.chainId,
			hardfork: EMBEDDED_HARDFORK,
			stateHistory: {blocks: STATE_HISTORY_BLOCKS},
			persistence: createIndexedDBPersistence({db}),
		});
		const {
			hardfork: _fork,
			logTip: _tip,
			unfolded: _unfolded,
			...dump
		} = (await reader.dumpState()) as SerializedState & {
			logTip?: unknown;
			unfolded?: unknown;
		};
		await reader.dispose();
		// `save` writes the dump untagged and drops the log: what 0.9 wrote.
		const adapter = createIndexedDBPersistence({db});
		await adapter.save(dump as SerializedState);
		const before = await adapter.loadLog();

		const error = await open({storage, key}).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(UnrestorableWorldError);
		expect((error as UnrestorableWorldError).detail).toMatch(/hardfork/);
		expect(storage.items.get(key)).toBe(String(first.chainId));
		expect(await adapter.loadLog()).toEqual(before);
	});

	it('builds a chain that never mined a block again, from today\u2019s genesis', async () => {
		// A first boot whose deploy failed left only a genesis behind under webevm
		// 0.11.0, which wrote block 0 at once, here one funding nobody: the world
		// must not restore it, or a fix to the balances would never take effect.
		// webevm writes it no more, so the test saves it itself.
		const storage = memoryStorage();
		const key = 'offline-world-test:never-mined';
		const remembered = mintChainId();
		storage.setItem(key, String(remembered));
		const stale = await createNode({
			chainId: remembered,
			hardfork: EMBEDDED_HARDFORK,
			stateHistory: {blocks: STATE_HISTORY_BLOCKS},
		});
		const adapter = createIndexedDBPersistence({db: chainDb(remembered)});
		await adapter.save(await stale.dumpState());
		await stale.dispose();
		expect((await adapter.loadLog())?.base).toBeTruthy();

		const steps: string[] = [];
		const world = await open({storage, key, steps});
		expect(world.chainId).toBe(remembered);
		expect(steps).not.toContain('starting a fresh chain');
		expect(await codeAt(world)).not.toBe('0x');
	});

	it('tells the player a chain webevm will not replay cannot be restored, then plays a fresh one on their word', async () => {
		const storage = memoryStorage();
		const key = 'offline-world-test:refused';
		const first = await open({storage, key});
		await close(first);

		// A record that does not follow the one before it, as two writers or a
		// damaged store leave: webevm refuses the chain at `createNode` rather
		// than replay a different one, and writes nothing.
		const adapter = createIndexedDBPersistence({db: chainDb(first.chainId)});
		const saved = await adapter.loadLog();
		const lastSeq = Math.max(
			saved?.covers ?? 0,
			...(saved?.records ?? []).map((r) => r.seq),
		);
		await adapter.appendLog([
			{
				format: 1,
				seq: lastSeq + 1,
				prev: `0x${'ab'.repeat(32)}`,
				kind: 'cheat',
				method: 'evm_setBalance',
				params: [`0x${'00'.repeat(19)}01`, '0x1'],
			},
		]);
		const before = await adapter.loadLog();

		// Told, and nothing replaced: the same id, the same store, every reload.
		for (const _attempt of [1, 2]) {
			const error = await open({storage, key}).catch((e: unknown) => e);
			expect(error).toBeInstanceOf(UnrestorableWorldError);
			expect((error as UnrestorableWorldError).detail).toMatch(
				/refusing to load the saved chain/,
			);
			expect(storage.items.get(key)).toBe(String(first.chainId));
		}

		// The player starts a fresh chain (the reset forgets the remembered id):
		// a new world, and the refused one still there as it was, orphaned.
		storage.items.delete(key);
		const steps: string[] = [];
		const fresh = await open({storage, key, steps});
		expect(fresh.chainId).not.toBe(first.chainId);
		expect(await codeAt(fresh)).not.toBe('0x');
		expect(await adapter.loadLog()).toEqual(before);
	});
});

describe('createOfflineBoot', () => {
	it('is Idle until started, reports its steps, and is Ready with what the build returned', async () => {
		const boot = createOfflineBoot(async (booting) => {
			booting('one');
			expect(get(boot.status)).toEqual({step: 'Booting', what: 'one'});
			return {answer: 42};
		});
		expect(get(boot.status)).toEqual({step: 'Idle'});
		expect(boot.current()).toBeUndefined();

		const result = await boot.start();
		expect(result).toEqual({step: 'Ready', answer: 42});
		expect(get(boot.status)).toEqual({step: 'Ready', answer: 42});
	});

	it('builds once however often it is started, and hands every caller the same boot', async () => {
		const build = vi.fn(
			async (_booting: (what: string) => void, n: number) => ({
				n,
			}),
		);
		const boot = createOfflineBoot(build);
		const a = boot.start(1);
		const b = boot.start(2);
		expect(boot.current()).toBe(a);
		expect(b).toBe(a);
		expect(await a).toEqual({step: 'Ready', n: 1});
		expect(await boot.start(3)).toEqual({step: 'Ready', n: 1});
		expect(build).toHaveBeenCalledTimes(1);
	});

	it('fails as Failed with the message, and builds again on the next start', async () => {
		let attempt = 0;
		const boot = createOfflineBoot(async () => {
			attempt++;
			if (attempt === 1) throw new Error('a deploy script threw');
			return {attempt};
		});
		expect(await boot.start()).toEqual({
			step: 'Failed',
			error: 'a deploy script threw',
		});
		expect(get(boot.status)).toEqual({
			step: 'Failed',
			error: 'a deploy script threw',
		});
		expect(boot.current()).toBeUndefined();

		expect(await boot.start()).toEqual({step: 'Ready', attempt: 2});
	});

	it('marks a world that cannot be restored, so a page offers only a fresh chain', async () => {
		const boot = createOfflineBoot(async () => {
			throw new UnrestorableWorldError(
				new Error('webevm: refusing to load the saved chain: damaged'),
			);
		});
		const status = await boot.start();
		expect(status).toMatchObject({step: 'Failed', unrestorable: true});
		expect((status as {error: string}).error).toMatch(/Start afresh/);
	});
});

describe('connectTheWorld', () => {
	function fakeConnection(
		targetStep: 'WalletConnected' | 'SignedIn',
		landsOn: string = 'WalletConnected',
	) {
		const calls: string[] = [];
		return {
			calls,
			connection: {
				targetStep,
				subscribe: (run: (value: unknown) => void) => {
					run({step: landsOn});
					return () => {};
				},
				ensureConnected: async (step?: string) => {
					calls.push(`ensureConnected:${step}`);
				},
				requestSignature: async () => {
					calls.push('requestSignature');
				},
			},
		};
	}

	it('connects the wallet and stops there when the app targets WalletConnected', async () => {
		const fake = fakeConnection('WalletConnected');
		await connectTheWorld(fake.connection as never);
		expect(fake.calls).toEqual(['ensureConnected:WalletConnected']);
	});

	it('connects, then asks the world\u2019s own wallet for the sign-in when the app targets SignedIn', async () => {
		const fake = fakeConnection('SignedIn');
		await connectTheWorld(fake.connection as never);
		expect(fake.calls).toEqual([
			'ensureConnected:WalletConnected',
			'requestSignature',
		]);
	});

	it('asks for nothing more when the connection restored a remembered sign-in', async () => {
		const fake = fakeConnection('SignedIn', 'SignedIn');
		await connectTheWorld(fake.connection as never);
		expect(fake.calls).toEqual(['ensureConnected:WalletConnected']);
	});
});
