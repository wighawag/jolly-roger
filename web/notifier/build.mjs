// Builds what the notifier's three services run, into notifier/.generated/:
//
// - processor.bundle.js: the subject's processor as one self-contained file
//   (`subject.mjs`: the greetings' here), for `etherfold run -p`;
// - source.json: what to index (INDEXING_SOURCE), the subject's contract's
//   address, start block and handled events, read from the contracts'
//   deployment;
// - triggers.js: `triggers.ts`, the app's trigger definitions as a function of
//   source.json, a module that imports nothing, for a hosted trigger service;
// - serve.js: `serve.ts`, the push server, the indexer and the trigger service
//   (the app's trigger definitions bundled in, the services' packages not).
//
//   node notifier/build.mjs [deployment]   (default: localhost; or NOTIFIER_DEPLOYMENT)
//
// It waits for the deployment to exist, so a dev pane can start before the
// contracts are deployed, and, given NOTIFIER_RPC_URL (the dev panes run it
// through ldenv), for the deployment of the chain that node runs.
import {build} from 'esbuild';
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {waitForCurrentDeployment} from './current-deployment.mjs';
import {subject} from './subject.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, '..');
const out = path.join(here, '.generated');
const deployment =
	process.argv[2] ?? process.env.NOTIFIER_DEPLOYMENT ?? 'localhost';
const deployments = path.join(
	web,
	'..',
	'contracts',
	'deployments',
	deployment,
);
const registryFile = path.join(deployments, `${subject.contract}.json`);

if (!existsSync(registryFile)) {
	console.log(`waiting for ${path.relative(process.cwd(), registryFile)} ...`);
	while (!existsSync(registryFile)) {
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
}
// and, when the node is known (the dev panes, through ldenv), for the
// deployment of the chain it runs, not the previous chain's (current-deployment.mjs)
if (process.env.NOTIFIER_RPC_URL) {
	const chainFile = path.join(deployments, '.chain');
	await waitForCurrentDeployment(process.env.NOTIFIER_RPC_URL, () =>
		existsSync(registryFile) && existsSync(chainFile)
			? JSON.parse(readFileSync(chainFile, 'utf8'))
			: undefined,
	);
}
mkdirSync(out, {recursive: true});

// every file lands by a rename, so the three panes building at once never read
// a half-written one
function land(file, contents) {
	const partial = `${file}.${process.pid}.partial`;
	writeFileSync(partial, contents);
	renameSync(partial, file);
}
async function bundle(options) {
	const result = await build({...options, write: false, logLevel: 'warning'});
	for (const file of result.outputFiles) land(file.path, file.contents);
}

await bundle({
	entryPoints: [path.join(web, subject.processor)],
	bundle: true,
	format: 'esm',
	// as stratagems' bundle: the browser's resolution, so a package's node-only
	// half (ws) is its browser stub, and the bundle runs in a tab or in Node
	platform: 'browser',
	minify: true,
	outfile: path.join(out, 'processor.bundle.js'),
});

await bundle({
	entryPoints: [path.join(here, 'triggers.ts')],
	bundle: true,
	format: 'esm',
	platform: 'node',
	target: 'node22',
	// the definitions import types only, so nothing is left to resolve
	packages: 'external',
	outfile: path.join(out, 'triggers.js'),
});

// the services' log sink, its own module so serve.js loads it BEFORE the
// services' packages: their loggers are made as they load (log-sink.ts)
await bundle({
	entryPoints: [path.join(here, 'log-sink.ts')],
	bundle: true,
	format: 'esm',
	platform: 'node',
	target: 'node22',
	outfile: path.join(out, 'log-sink.js'),
});

await bundle({
	plugins: [
		{
			name: 'log-sink-apart',
			setup(build) {
				build.onResolve({filter: /^\.\/log-sink\.js$/}, () => ({
					path: './log-sink.js',
					external: true,
				}));
			},
		},
	],
	entryPoints: [path.join(here, 'serve.ts')],
	bundle: true,
	format: 'esm',
	platform: 'node',
	target: 'node22',
	// the services' packages are resolved from web/node_modules at run time
	packages: 'external',
	outfile: path.join(out, 'serve.js'),
});

// what to index: the events the processor handles, as `indexingSource` does
const {createProcessor} = await import(
	pathToFileURL(path.join(out, 'processor.bundle.js')).href
);
const processor = createProcessor();
const registry = JSON.parse(readFileSync(registryFile, 'utf8'));
const chain = JSON.parse(
	readFileSync(path.join(deployments, '.chain'), 'utf8'),
);
const source = {
	chainId: String(chain.chainId),
	...(chain.genesisHash ? {genesisHash: chain.genesisHash} : {}),
	contracts: [
		{
			// each handled event once: a router's merged ABI (a game's) may list
			// one twice
			abi: [
				...new Map(
					registry.abi
						.filter(
							(entry) =>
								entry.type === 'event' &&
								typeof processor[`on${entry.name}`] === 'function',
						)
						// by signature: two copies may differ in names or key order
						.map((entry) => [
							`${entry.name}(${entry.inputs.map((input) => input.type).join(',')})`,
							entry,
						]),
				).values(),
			],
			address: registry.address,
			...(registry.receipt?.blockNumber !== undefined
				? {startBlock: Number(registry.receipt.blockNumber)}
				: {}),
		},
	],
};
land(path.join(out, 'source.json'), JSON.stringify(source, null, 2));
console.log(
	`notifier built for ${deployment}: ${subject.contract} ${registry.address} on chain ${source.chainId}`,
);
