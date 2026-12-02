/**
 * `rocketh-export` for the DEV deploy (`:deploy:dev+export`), naming a fresh
 * dev chain after the project and its start time (see ./dev-chain-name.ts).
 *
 * Takes rocketh-export's own arguments and passes them on unchanged, adding
 * `--dev-chain-name` when the environment's records were made on a chain id in
 * rocketh's local dev range. The id is read from the records
 * (`deployments/<environment>/.chain`, written by the deploy that just ran), the
 * project's name from the repo's root package.json.
 *
 * A Node script rather than a shell substitution in package.json, so it works
 * the same on Windows.
 */
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {devChainName, devChainNameArgs} from './dev-chain-name.js';

const contractsDir = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);

function optionValue(names: string[]): string | undefined {
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		for (const name of names) {
			if (arg === name) return args[i + 1];
			if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
		}
	}
	return undefined;
}

function recordedChainId(environment: string | undefined): number | undefined {
	if (!environment) return undefined;
	const deploymentsDir = optionValue(['-d', '--deployments']) ?? 'deployments';
	const file = join(contractsDir, deploymentsDir, environment, '.chain');
	if (!existsSync(file)) return undefined;
	try {
		const id = Number(JSON.parse(readFileSync(file, 'utf-8')).chainId);
		return Number.isSafeInteger(id) ? id : undefined;
	} catch {
		return undefined;
	}
}

function projectName(): string {
	try {
		return String(
			JSON.parse(
				readFileSync(join(contractsDir, '..', 'package.json'), 'utf-8'),
			).name ?? '',
		);
	} catch {
		return '';
	}
}

const chainId = recordedChainId(optionValue(['-e', '--environment']));
const name =
	chainId === undefined
		? undefined
		: devChainName({projectName: projectName(), chainId});

// The bin's own script, run with this Node: no shell, no `.cmd` shim.
// `@rocketh/export` exports its entry for `import` only, so it is resolved the
// way an import is; its bin, `cli.js`, sits beside it.
const cli = join(
	dirname(fileURLToPath(import.meta.resolve('@rocketh/export'))),
	'cli.js',
);

const result = spawnSync(
	process.execPath,
	[cli, ...args, ...devChainNameArgs(name)],
	{stdio: 'inherit'},
);
if (result.error) {
	console.error(
		`export-dev: could not run rocketh-export (${cli}): ${result.error.message}`,
	);
}
process.exit(result.status ?? 1);
