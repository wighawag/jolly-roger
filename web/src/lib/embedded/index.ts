/**
 * AN EMBEDDED CHAIN: the mechanism, with no route and no opinion about what an
 * app does with it.
 *
 * `embedded-chain` is the MECHANISM's word and belongs to the framework;
 * `offline` is the EXPERIENCE a player chooses and belongs to the app. Nothing
 * in this folder says `offline`, deliberately, and an app's own launch menu
 * should.
 *
 * WHY THE MECHANISM IS HERE AND NOT IN THE ROUTE THAT DEMOS IT. A descendant of
 * this template deletes inherited demo routes (template-commit-reveal deleted
 * `routes/demo/` and takes the resulting `CONFLICT (modify/delete)` on every
 * merge), so anything world-building written inside a route is thrown away by
 * the repos that most want it. The route is the demo; this is the thing.
 */
export {createEmbeddedWorld, restoreIsCoherent} from './world.js';
export type {
	EmbeddedWorld,
	EmbeddedWorldSpec,
	ProvisionParams,
} from './world.js';
export {startEmbeddedNode} from './node.js';
export {createWorldClaim, letGoOfWorld, LET_GO} from './claim.js';
export type {WorldClaim, WorldClaimState, WorldClaimParams} from './claim.js';
export {createWorldReset} from './reset.js';
export type {WorldReset, WorldResetState, WorldResetParams} from './reset.js';
export {announceEmbeddedWallet} from './wallet.js';
export type {EmbeddedWallet} from './wallet.js';
export type {
	EmbeddedNode,
	StartEmbeddedNodeParams,
	WorldNode,
	WorldNodeFactory,
} from './node.js';
export {webSocketNodeFactory, deleteWebSocketWorld} from './websocket-node.js';
export type {
	WebSocketNodeParams,
	WebSocketWorldNode,
} from './websocket-node.js';
export {connectJsonRpc, JsonRpcError} from './json-rpc-websocket.js';
export type {JsonRpcSocket} from './json-rpc-websocket.js';
export {deployWorldContracts, composeWorldConfig} from './deploy.js';
export {
	createEmbeddedDeployments,
	expectedContractNames,
} from './deployments.js';
export type {EmbeddedChainMetadata} from './deployments.js';
export {
	mintChainId,
	rememberChainId,
	forgetChainId,
	isEmbeddedChainId,
	MIN_EMBEDDED_CHAIN_ID,
	MAX_EMBEDDED_CHAIN_ID,
	MAX_CHAIN_ID,
} from './chain-id.js';
export type {DeployScript, EIP1193ProviderLike, RockethSetup} from './types.js';
