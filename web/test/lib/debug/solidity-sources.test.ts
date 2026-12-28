import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {sourcesOf} from '../../../src/routes/debug/solidity-sources/sources.js';

const roots: string[] = [];
afterEach(() => {
	vi.restoreAllMocks();
	for (const root of roots.splice(0)) rmSync(root, {recursive: true});
});

const PATH = 'project/src/Game.sol';

/** A `contracts` folder whose records of `sepolia` are these. */
function contracts(records: Record<string, unknown>) {
	const root = mkdtempSync(join(tmpdir(), 'solidity-sources-'));
	roots.push(root);
	mkdirSync(join(root, 'deployments', 'sepolia'), {recursive: true});
	for (const [name, record] of Object.entries(records))
		writeFileSync(
			join(root, 'deployments', 'sepolia', `${name}.json`),
			JSON.stringify(record),
		);
	const code = {object: 'aa', sourceMap: '0:1:0:-'};
	return {
		root,
		cache: join(root, 'cache'),
		solc: async () =>
			JSON.stringify({
				sources: {[PATH]: {id: 0}},
				contracts: {
					[PATH]: {
						Game: {abi: [], evm: {bytecode: code, deployedBytecode: code}},
					},
				},
			}),
	};
}
const GAME = {
	bytecode: '0xaa',
	metadata: JSON.stringify({
		language: 'Solidity',
		compiler: {version: '0.8.28+commit.7893614a'},
		settings: {compilationTarget: {[PATH]: 'Game'}},
		sources: {[PATH]: {content: 'contract Game {}'}},
	}),
};

describe('the sources the Solidity debugger is given', () => {
	it('are those of the network the app is of, with nothing compiled', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const sources = await sourcesOf({
			...contracts({Game: GAME, Old: {bytecode: '0xaa'}}),
			network: 'sepolia',
			withProject: false,
		});
		expect(sources.texts).toEqual(['contract Game {}']);
		// and what is missing is said to who runs it
		expect(warn).toHaveBeenCalledOnce();
		expect(warn.mock.calls[0][1]).toContain('Old');
	});

	it('are still those when the project is not compiled', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const sources = await sourcesOf({
			...contracts({Game: GAME}),
			network: 'sepolia',
			withProject: true,
		});
		expect(sources.compilations).toHaveLength(1);
	});

	it('are an error when there is none', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		await expect(
			sourcesOf({
				...contracts({Game: GAME}),
				network: 'mainnet',
				withProject: false,
			}),
		).rejects.toThrow('no source of any contract');
	});
});
