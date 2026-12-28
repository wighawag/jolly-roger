import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fromCall, openSession} from 'solidity-debug-wasm';
import {readHardhat} from 'solidity-debug-wasm/files';
import {wasmUrl} from 'solidity-debug-wasm/wasm-url';
import {afterAll, describe, expect, it, vi} from 'vitest';

vi.mock('#lib/debug/solidity/enabled.js', () => ({
	ENABLED: true,
	IS_DEV_SERVER: true,
}));
vi.mock('#lib/deployments-store.js', () => ({
	deployments: {get: () => ({name: 'sepolia'})},
}));

const CONTRACTS = fileURLToPath(
	new URL('../../../../contracts', import.meta.url),
);
const ARTIFACT = 'artifacts/src/GreetingsRegistry/GreetingsRegistry.sol';
const folder = mkdtempSync(join(tmpdir(), 'solidity-route-'));
afterAll(() => {
	vi.restoreAllMocks();
	rmSync(folder, {recursive: true});
});

/**
 * The real route, over the real build of `contracts` and a record of the same contract,
 * which is what every dev server has once it is deployed. The record is compiled again
 * with the official solc, downloaded the first time.
 */
describe('the sources the dev server gives', () => {
	it('show a contract that is in the project and in its deployment records', async () => {
		const contracts = join(folder, 'contracts');
		const records = join(contracts, 'deployments', 'sepolia');
		mkdirSync(records, {recursive: true});
		mkdirSync(join(folder, 'web'));
		symlinkSync(join(CONTRACTS, 'artifacts'), join(contracts, 'artifacts'));
		const artifact = JSON.parse(
			readFileSync(join(CONTRACTS, ARTIFACT, 'GreetingsRegistry.json'), 'utf8'),
		);
		const {output} = JSON.parse(
			readFileSync(
				join(
					CONTRACTS,
					'artifacts/build-info',
					`${artifact.buildInfoId}.output.json`,
				),
				'utf8',
			),
		);
		const {metadata} =
			output.contracts[artifact.inputSourceName].GreetingsRegistry;
		writeFileSync(
			join(records, 'GreetingsRegistry.json'),
			JSON.stringify({metadata, bytecode: artifact.bytecode}),
		);
		vi.spyOn(process, 'cwd').mockReturnValue(join(folder, 'web'));

		const {GET} =
			await import('../../../src/routes/debug/solidity-sources/+server.js');
		const response = await GET({} as Parameters<typeof GET>[0]);
		const sources = await response.json();
		const origins = sources.compilations.filter(
			({contracts}: {contracts: {name: string}[]}) =>
				contracts.some(({name}) => name === 'GreetingsRegistry'),
		);
		// or this says nothing of the two together
		expect(readHardhat({root: contracts})?.compilations).toHaveLength(1);
		expect(origins).toHaveLength(2);

		const step = {pc: 0, op: 'PUSH1', gas: 9, gasCost: 3, depth: 1, stack: []};
		const answers: Record<string, unknown> = {
			web3_clientVersion: 'a node',
			eth_blockNumber: '0x1',
			eth_getCode: artifact.deployedBytecode,
			eth_getStorageAt: '0x0',
			debug_traceCall: {structLogs: [step], failed: true, returnValue: '0x'},
		};
		const session = await openSession(
			await fromCall(async ({method}) => answers[method], {
				to: `0x${'11'.repeat(20)}`,
			}),
			{wasm: readFileSync(wasmUrl), sources},
		);
		const {noSource, path} = await session.at(0);
		session.close();
		expect(noSource).toBeUndefined();
		expect(path[0].contract).toBe('GreetingsRegistry');
	}, 60_000);
});
