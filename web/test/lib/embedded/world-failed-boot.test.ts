import {describe, it, expect} from 'vitest';
import {createNode} from 'webevm';
import {createEmbeddedWorld} from '#lib/embedded/index.js';
import type {WorldNodeFactory} from '#lib/embedded/node.js';
import {config, extensions, APP_SCRIPTS} from '../app-world';

// A BOOT THAT FAILS LETS GO OF ITS NODE (`createEmbeddedWorld`): a retry starts
// another node, and the first would otherwise stay open (a Worker, or a world
// on a node outside the tab with its wake still announcing). Its own file, so
// a descendant that rewrites `world.test.ts` inherits it unchanged.

const DEPLOYER =
	'0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;
const ADMIN =
	'0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as const;

describe('a world whose boot fails', () => {
	it('disposes of its node before the failure reaches the caller', async () => {
		let disposed = 0;
		const recording: WorldNodeFactory = async (options) => {
			const node = await createNode(options);
			return {
				...node,
				request: node.request.bind(node),
				onNewHead: node.onNewHead.bind(node),
				dispose: async () => {
					disposed++;
					await node.dispose();
				},
			};
		};
		await expect(
			createEmbeddedWorld({
				chainId: 9007199254740124,
				chain: {
					name: 'Embedded',
					nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
				},
				rocketh: {config, extensions},
				scripts: APP_SCRIPTS,
				accounts: {deployer: DEPLOYER, admin: ADMIN},
				initialBalances: {
					'0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266': 10n ** 24n,
					'0x70997970C51812dc3A010C7d01b50e0d17dc79C8': 10n ** 24n,
				},
				createNode: recording,
				provision: async () => {
					throw new Error('provision failed');
				},
			}),
		).rejects.toThrow('provision failed');
		expect(disposed).toBe(1);
	});
});
