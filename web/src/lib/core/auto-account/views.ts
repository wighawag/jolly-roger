import type {
	ConnectionFlowModal,
	ConnectionFlowViews,
} from '#lib/core/connection/connection-flow-state.js';
import type {AutoAccount} from './auto-account.js';
import NoView from './NoView.svelte';

/**
 * What the flow says of a wallet being waited for, which is about nothing while
 * the browser's own account connects: it answers by itself.
 */
const ABOUT_A_WALLET: readonly ConnectionFlowModal[] = [
	'waitingForConnection',
	'confirmSignIn',
	'waitingForSignature',
	'walletPrompt',
];

/**
 * The connection flow's views, with those steps silent WHILE the automatic
 * account connects and only then: a player who signs in with a wallet beside it
 * is told what they always were, and a failure is always shown. A view the app
 * has of its own is the app's.
 */
export function quietViews(
	views: ConnectionFlowViews,
	autoAccount: Pick<AutoAccount, 'connecting'> | undefined,
): ConnectionFlowViews {
	if (!autoAccount) return views;
	const quiet = {component: NoView, shows: autoAccount.connecting};
	return {
		...Object.fromEntries(ABOUT_A_WALLET.map((modal) => [modal, quiet])),
		...views,
	};
}
