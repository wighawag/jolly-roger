// Is a deployment the one of the chain the node runs now?
//
// The notifier's build (build.mjs) reads `contracts/deployments/<name>/.chain`
// into source.json, and etherfold refuses a source whose chain is not its
// node's. A dev start that changes the chain (every `localup start`, every
// start with `DEV_CHAIN_ID=fresh`, and on the same id every hardhat restart,
// which is a new block 0) opens the notifier's panes while the folder still
// holds the PREVIOUS chain's records, until the new deploy moves them to
// `.previous`. So the build waits until `.chain` names the node's chain id and
// block 0 (`waitForCurrentDeployment`), when it knows the node
// (NOTIFIER_RPC_URL, which the dev panes get through ldenv).

/**
 * @param {{chainId: string | number, genesisHash?: string}} recorded the deployment's `.chain`
 * @param {{chainId: string, genesisHash: string}} node `eth_chainId` (hex) and block 0's hash
 */
export function isCurrentDeployment(recorded, node) {
	if (BigInt(recorded.chainId) !== BigInt(node.chainId)) return false;
	if (!recorded.genesisHash) return true;
	return recorded.genesisHash.toLowerCase() === node.genesisHash.toLowerCase();
}

/** @param {string} url @param {string} method @param {unknown[]} params */
async function call(url, method, params) {
	const response = await fetch(url, {
		method: 'POST',
		headers: {'content-type': 'application/json'},
		body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
		signal: AbortSignal.timeout(5000),
	});
	const {result} = await response.json();
	return result;
}

/**
 * The node's chain id (hex) and block 0's hash.
 * @param {string} rpcUrl
 */
export async function nodeChain(rpcUrl) {
	const chainId = await call(rpcUrl, 'eth_chainId', []);
	const block = await call(rpcUrl, 'eth_getBlockByNumber', ['0x0', false]);
	return {chainId, genesisHash: block.hash};
}

/**
 * Waits until `readChain()` (the deployment's `.chain`, or undefined while it
 * is missing) is the node's chain, polling every second.
 * @param {string} rpcUrl
 * @param {() => {chainId: string | number, genesisHash?: string} | undefined} readChain
 * @param {(message: string) => void} [log]
 */
export async function waitForCurrentDeployment(
	rpcUrl,
	readChain,
	log = console.log,
) {
	let said = false;
	for (;;) {
		try {
			const recorded = readChain();
			if (recorded && isCurrentDeployment(recorded, await nodeChain(rpcUrl)))
				return;
		} catch {
			// the node is not up yet, or a file is being rewritten: try again
		}
		if (!said) {
			log(
				`waiting for the deployment of the chain the node at ${rpcUrl} runs ...`,
			);
			said = true;
		}
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
}
