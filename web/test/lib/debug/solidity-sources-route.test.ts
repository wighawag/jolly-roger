import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fromCall, openSession} from 'solidity-debug-wasm';
import {wasmUrl} from 'solidity-debug-wasm/wasm-url';
import {afterAll, describe, expect, it, vi} from 'vitest';

const folder = mkdtempSync(join(tmpdir(), 'solidity-route-'));
afterAll(() => {
	vi.restoreAllMocks();
	rmSync(folder, {recursive: true});
});

const PATH = 'project/src/Game.sol';
const TEST = 'project/test/Game.t.sol';
const TEXT = 'contract Game { fallback() external { revert(); } }';
const CODE = '60006000fd';
const VERSION = '0.8.28+commit.7893614a';

/**
 * What solc gives for the contract, whose file has this number. The last instruction is
 * of code solc wrote itself, which is in no file: its number is the one after the last,
 * and its place moves with the numbers.
 */
const compiled = (id: number, place: number) => {
	const code = {
		object: CODE,
		sourceMap: `16:33:${id}:-:0;38:8;${place}:4:${id + 1}`,
	};
	return {
		sources: {...(id > 0 && {[TEST]: {id: 0}}), [PATH]: {id}},
		contracts: {
			[PATH]: {
				Game: {
					abi: [],
					evm: {bytecode: code, deployedBytecode: code, methodIdentifiers: {}},
					storageLayout: {storage: [], types: {}},
				},
			},
		},
	};
};

vi.mock('#lib/debug/solidity/enabled.js', () => ({
	ENABLED: true,
	IS_DEV_SERVER: true,
}));
vi.mock('#lib/deployments-store.js', () => ({
	deployments: {get: () => ({name: 'sepolia'})},
}));
// all but the compiler, which would be downloaded
vi.mock('solidity-debug-wasm/deployments', async (original) => {
	const real =
		await original<typeof import('solidity-debug-wasm/deployments')>();
	return {
		readDeployments: (options: {folder: string}) =>
			real.readDeployments({
				...options,
				cache: join(folder, 'cache'),
				solc: async () => JSON.stringify(compiled(0, 70)),
			}),
	};
});

function write(files: Record<string, unknown>) {
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(folder, path)), {recursive: true});
		writeFileSync(join(folder, path), JSON.stringify(content));
	}
}

/**
 * The real route over a project and a record of the same contract, which is what every
 * dev server has once the contract is deployed. It is compiled with the tests in the one,
 * and alone in the other. Nothing here is of the contracts of this app.
 */
describe('the sources the dev server gives', () => {
	it('show a contract that is in the project and in its deployment records', async () => {
		write({
			'web/package.json': {},
			'contracts/artifacts/src/Game.sol/Game.json': {
				contractName: 'Game',
				sourceName: 'src/Game.sol',
				inputSourceName: PATH,
				buildInfoId: 'one',
			},
			'contracts/artifacts/build-info/one.json': {
				solcVersion: '0.8.28',
				input: {
					settings: {},
					sources: {[TEST]: {content: '// a test'}, [PATH]: {content: TEXT}},
				},
			},
			'contracts/artifacts/build-info/one.output.json': {
				output: compiled(1, 72),
			},
			'contracts/deployments/sepolia/Game.json': {
				bytecode: `0x${CODE}`,
				metadata: JSON.stringify({
					language: 'Solidity',
					compiler: {version: VERSION},
					settings: {compilationTarget: {[PATH]: 'Game'}},
					sources: {[PATH]: {content: TEXT}},
				}),
			},
		});
		vi.spyOn(process, 'cwd').mockReturnValue(join(folder, 'web'));

		const {GET} =
			await import('../../../src/routes/debug/solidity-sources/+server.js');
		const response = await GET({} as Parameters<typeof GET>[0]);
		const sources = await response.json();
		// or this says nothing of the two together
		expect(sources.compilations).toHaveLength(2);

		const step = {gas: 9, gasCost: 3, depth: 1};
		const answers: Record<string, unknown> = {
			web3_clientVersion: 'a node',
			eth_blockNumber: '0x1',
			eth_getCode: `0x${CODE}`,
			debug_traceCall: {
				structLogs: [
					{...step, pc: 0, op: 'PUSH1', stack: []},
					{...step, pc: 2, op: 'PUSH1', stack: ['0x0']},
					{...step, pc: 4, op: 'REVERT', stack: ['0x0', '0x0']},
				],
				failed: true,
				returnValue: '0x',
			},
		};
		const session = await openSession(
			await fromCall(async ({method}) => answers[method], {
				to: `0x${'11'.repeat(20)}`,
			}),
			{wasm: readFileSync(wasmUrl), sources},
		);
		const {noSource, place} = await session.at(1);
		session.close();
		expect(noSource).toBeUndefined();
		expect(place).toMatchObject({file: 'src/Game.sol', line: 1});
	});
});
