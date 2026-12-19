import {describe, it, expect} from 'vitest';
import {get} from 'svelte/store';
import {APP_CONTRACT} from '#app-specific/test-world';
import {
	createEmbeddedDeployments,
	expectedContractNames,
} from '#lib/embedded/deployments.js';

const record = (address: `0x${string}`) => ({address, abi: [] as const});

describe('the deployment records of the world in the tab', () => {
	it('refuses to hand back a world missing a contract this app needs', () => {
		// The cast at the end of the builder is unavoidable (a runtime record
		// cannot carry the build-time literal type), so the type system stops
		// saying anything and this has to. Without it, a deploy script the world
		// forgot surfaces as `Cannot read properties of undefined`, in a tab,
		// after the player has started using the app.
		expect(() =>
			createEmbeddedDeployments({
				chainId: 9007199254740000,
				chain: {name: 'Embedded'},
				name: 'embedded',
				contracts: {},
				expected: [APP_CONTRACT],
			}),
		).toThrow(new RegExp(APP_CONTRACT));
	});

	it('carries the minted chain id and the records it was given', () => {
		const contracts = {
			[APP_CONTRACT]: record('0x0000000000000000000000000000000000000001'),
		};
		const store = createEmbeddedDeployments({
			chainId: 9007199254740000,
			chain: {name: 'Embedded', properties: {averageBlockTimeMs: 1}},
			name: 'embedded',
			contracts,
			expected: [APP_CONTRACT],
		});
		expect(store.get().chain.id).toBe(9007199254740000);
		expect(store.get().contracts[APP_CONTRACT].address).toBe(
			'0x0000000000000000000000000000000000000001',
		);
		// and it is a real store, because the context subscribes to it
		expect(get(store).name).toBe('embedded');
	});

	it('has no rpc url, which is a supported state and not a hole', () => {
		const store = createEmbeddedDeployments({
			chainId: 9007199254740000,
			chain: {name: 'Embedded'},
			name: 'embedded',
			contracts: {
				[APP_CONTRACT]: record('0x0000000000000000000000000000000000000001'),
			},
			expected: [],
		});
		expect(store.get().chain.rpcUrls.default.http).toEqual([]);
	});

	it('knows what this app was built against, rather than being told', () => {
		// Read off the generated file so the expectation cannot drift from what
		// the app's own code looks for.
		expect(expectedContractNames().length).toBeGreaterThan(0);
	});
});

// ---------------------------------------------------------------------------

import {restoreIsCoherent} from '#lib/embedded/index.js';

describe('whether a restored world is still a world', () => {
	const chainAt = (blockNumber: number) => ({
		request: async () => `0x${blockNumber.toString(16)}`,
	});
	const store = (paths: string[]) => ({paths: () => paths});

	it('accepts a first run: no records, no chain', async () => {
		await expect(
			restoreIsCoherent({provider: chainAt(0), vfs: store([])}),
		).resolves.toBe(true);
	});

	it('accepts a real restore: records and a chain', async () => {
		await expect(
			restoreIsCoherent({
				provider: chainAt(5),
				vfs: store([`deployments/embedded/${APP_CONTRACT}.json`]),
			}),
		).resolves.toBe(true);
	});

	it('REFUSES records that outlived their chain', async () => {
		// The dangerous one, and the reason this is checked BEFORE deploying:
		// rocketh skips a deploy it believes it has done, and the script then
		// reads a contract that is not there. Measured: the boot throws while
		// decoding `0x`, so a check placed afterwards never runs.
		await expect(
			restoreIsCoherent({
				provider: chainAt(0),
				vfs: store([`deployments/embedded/${APP_CONTRACT}.json`]),
			}),
		).resolves.toBe(false);
	});

	it('refuses a chain whose records are gone, which is only wasteful', async () => {
		await expect(
			restoreIsCoherent({provider: chainAt(5), vfs: store([])}),
		).resolves.toBe(false);
	});
});
