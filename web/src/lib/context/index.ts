/**
 * The app context, composed.
 *
 * Two halves, deliberately in two files, and the services beside them:
 *
 * - `./core.ts` is the template's. Connection, executors, balances, transaction
 *   observation, in-flight safety, navigation and overlays. A descendant merges
 *   it down from upstream forever, so the less it differs the better.
 * - `./app.ts` is THIS app: the greeting demo's chain reads and view model. It
 *   is the half a fork replaces, and the only one it should need to. It is
 *   reached through the `#app-specific` import (see web/package.json), so a fork may
 *   keep its half anywhere and point the alias at it.
 *
 * - `./services.ts` is what the app keeps per account outside the chain (this
 *   subscription at the push server, `with/push-notifications`; messaging and
 *   its switch, `with/messaging`, where a branch adds them), composed
 *   beside the app's half and handed to it, so an app that replaces that half
 *   carries them unedited.
 *
 * The core builds the app rather than the other way round, because the order
 * matters: the app needs the connection and accountData, and core's refresh
 * wiring and RPC health then need the app's chain reads. See the injection
 * point in `core.ts`.
 */
import {createCoreContext, type ConnectionFactory} from './core.js';
import {createAppContext, SIGNER_GRANT} from '#app-specific';
import {withServices} from './services.js';
import type {Context} from './types.js';
import {accountDataSync} from '#lib/sync/index.js';

export type {
	CoreServices,
	AppContext,
	AppFactory,
	ConnectionFactory,
	ConnectionRequest,
} from './core.js';

/**
 * @param options.establishConnection WHICH WORLD this context describes. Omit
 * it for the app's own remote chain, which is what a single-world app wants and
 * what every route here passes today. An app offering a second world - another
 * network, or an execution-only node in the tab - builds a context per world and
 * hands each one its own factory. See `ConnectionFactory` in `./core.ts`.
 */
export function createContext(options?: {
	establishConnection?: ConnectionFactory;
}): {
	context: Context;
	start: () => () => void;
} {
	// Both of the app's contributions travel the same way, and for the same
	// reason: `core.ts` must not import `app.ts`. The grant is the app's answer
	// to "what is this browser's key for", which two pieces of shared UI need and
	// neither can work out. See ui/delegation/grant.
	return createCoreContext({
		createApp: withServices(createAppContext),
		signerGrant: SIGNER_GRANT,
		establishConnection: options?.establishConnection,
		// `with/sync`: the account data syncs through waxdb (#lib/sync), for the
		// app's own chain only; a world beside it keeps its data to itself.
		accountDataSync: options?.establishConnection
			? undefined
			: accountDataSync(),
	});
}
