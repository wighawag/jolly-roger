import {describe, it, expect, afterEach} from 'vitest';
import {inTabChain} from '../../../vite.in-tab-chain';
import * as noWebevm from '#lib/embedded/no-webevm.js';
import {NO_IN_TAB_CHAIN} from '#lib/embedded/webevm.js';

// THE BUILD SWITCH THAT LEAVES WEBEVM OUT (`IN_TAB_CHAIN=false`). What it does
// to a real build is measured, not tested (embedded-chain plan EC3's Progress
// log on jolly-roger `work`); this pins the switch and what it resolves to.

const saved = process.env.IN_TAB_CHAIN;
afterEach(() => {
	if (saved === undefined) delete process.env.IN_TAB_CHAIN;
	else process.env.IN_TAB_CHAIN = saved;
});

type Resolving = {
	resolveId: (id: string) => string | null;
	config: () => {worker: {plugins: () => Resolving[]}};
};

describe('the in-tab chain build switch', () => {
	it('is inert unless the build says IN_TAB_CHAIN=false', () => {
		delete process.env.IN_TAB_CHAIN;
		expect(inTabChain()).toBe(false);
		process.env.IN_TAB_CHAIN = 'true';
		expect(inTabChain()).toBe(false);
	});

	it('resolves webevm and its subpaths to the refusing stub, in Workers too', () => {
		process.env.IN_TAB_CHAIN = 'false';
		const plugin = inTabChain() as unknown as Resolving;
		const stub = plugin.resolveId('webevm');
		expect(stub).toMatch(/src\/lib\/embedded\/no-webevm\.ts$/);
		expect(plugin.resolveId('webevm/worker-client')).toBe(stub);
		expect(plugin.resolveId('webevm/worker-host')).toBe(stub);
		expect(plugin.resolveId('viem')).toBeNull();
		const [worker] = plugin.config().worker.plugins();
		expect(worker.resolveId('webevm')).toBe(stub);
	});

	it('refuses every name the app runs webevm by', async () => {
		await expect(noWebevm.createNode()).rejects.toThrow(NO_IN_TAB_CHAIN);
		await expect(noWebevm.createWorkerNode()).rejects.toThrow(NO_IN_TAB_CHAIN);
		expect(() => noWebevm.createIndexedDBPersistence()).toThrow(
			NO_IN_TAB_CHAIN,
		);
		expect(() => noWebevm.createNodeWorkerApi()).toThrow(NO_IN_TAB_CHAIN);
	});
});
