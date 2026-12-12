// The notifier's build reads the deployment's `.chain` into `source.json`, and
// etherfold refuses a source whose chain is not the node's. On a start that
// changes the chain (every localup start, `DEV_CHAIN_ID=fresh`), the notifier's
// panes start while `contracts/deployments/localhost` still holds the
// PREVIOUS chain's records, until the new deploy moves them aside: the build
// read them and the indexer exited ("the provider is on chain X but this
// source indexes chain Y"; found by LD13's acceptance). So the build waits for
// the deployment of the node's chain.
import {describe, expect, it} from 'vitest';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {isCurrentDeployment} from '../../notifier/current-deployment.mjs';

const GENESIS =
	'0xd284334c7f07a50d766145dd9e5f3cc49ac8ba5512822599b16c68ffe58acb4a';

describe("the deployment of the node's chain", () => {
	it('is current when the chain id and block 0 match the node', () => {
		expect(
			isCurrentDeployment(
				{chainId: '313370029113096', genesisHash: GENESIS},
				{
					chainId: '0x11d022544bf08',
					genesisHash: GENESIS.toUpperCase().replace('0X', '0x'),
				},
			),
		).toBe(true);
	});

	it("is the previous chain's when the id differs", () => {
		expect(
			isCurrentDeployment(
				{chainId: '313370029113030', genesisHash: GENESIS},
				{chainId: '0x11d022544bf08', genesisHash: GENESIS},
			),
		).toBe(false);
	});

	it("is the previous chain's when block 0 differs (a restart on the same id)", () => {
		expect(
			isCurrentDeployment(
				{chainId: '31337', genesisHash: GENESIS},
				{chainId: '0x7a69', genesisHash: '0x' + '1'.repeat(64)},
			),
		).toBe(false);
	});

	it('goes by the id alone when the record has no genesis', () => {
		expect(
			isCurrentDeployment(
				{chainId: 31337},
				{chainId: '0x7a69', genesisHash: GENESIS},
			),
		).toBe(true);
	});

	it('is what the dev panes build with: through ldenv, so NOTIFIER_RPC_URL is set', () => {
		const web = JSON.parse(
			readFileSync(
				fileURLToPath(new URL('../../package.json', import.meta.url)),
				'utf8',
			),
		);
		for (const name of [
			'notifier:push',
			'notifier:index',
			'notifier:triggers',
		]) {
			expect(web.scripts[name], name).toMatch(
				/(^|&& )ldenv -d localhost node notifier\/build\.mjs &&/,
			);
			expect(web.scripts[name], name).not.toMatch(
				/(^|&& )node notifier\/build\.mjs/,
			);
		}
	});
});
