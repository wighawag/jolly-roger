import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {
	readDeployments,
	type DeploymentsOptions,
} from 'solidity-debug-wasm/deployments';
import {readProject} from 'solidity-debug-wasm/files';
import {mergeSources, type SoliditySources} from 'solidity-debug-wasm/sources';

/**
 * What the contracts were compiled from: those the app is of, as they were deployed
 * (`contracts/deployments/<network>`, proxies included), and on the dev server what
 * `contracts` compiled last too, which an edit can be ahead of.
 *
 * What a record or a build cannot give is said on the console. It is an error only when
 * nothing is left.
 */
export async function sourcesOf(options: {
	/** The folder of the contracts. */
	root: string;
	/** The network the app is of, as its records are called. */
	network: string;
	/** Whether what was compiled last is given too. */
	withProject: boolean;
	solc?: DeploymentsOptions['solc'];
	cache?: string;
}): Promise<SoliditySources> {
	const {root, network, withProject, solc, cache} = options;
	const found: SoliditySources[] = [];
	const problems: unknown[] = [];
	if (withProject) {
		try {
			found.push(readProject({root}));
		} catch (error) {
			problems.push(error);
		}
	}
	const folder = join(root, 'deployments', network);
	if (existsSync(folder)) {
		const {sources, skipped} = await readDeployments({folder, solc, cache});
		found.push(sources);
		for (const {record, why} of skipped) problems.push(`${record}: ${why}`);
	} else {
		problems.push(`there are no records in ${folder}`);
	}
	const sources = mergeSources(found);
	for (const problem of problems) console.warn('[solidity debugger]', problem);
	if (sources.compilations.length === 0)
		throw new Error('there is no source of any contract');
	return sources;
}
