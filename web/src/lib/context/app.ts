import {
	createOnchainState,
	type OnchainStateStore,
} from '#lib/onchain/state.js';
import {notFoundYetMs} from '#lib/account/not-found-yet.js';
import {createViewState} from '#lib/view/index.js';
import {
	composeGreetingView,
	createGreetingCounts,
	type CountedViewStateStore,
} from '#lib/onchain/indexer/counts.js';
import {indexerEnabled} from '#lib/indexer/switch.js';
import {PUBLIC_INDEXER_ENABLED} from '#lib/kit/env.js';
import type {EIP1193Provider} from 'viem';
// the push server and the trigger service a deployment configures
// (`./app.env.ts`), read through the app's one door to the environment
import * as env from '#lib/kit/env.js';
import {appOrigin} from '#lib/core/connection/app-origin.js';
import {canonicalURL} from '../../web-config.json';
import {resolveURLForThisPage} from '#lib/core/env/same-host.js';
import {
	createNotifications,
	TRIGGERS_SENDER,
	type Notifications,
} from '#lib/push/notifications.js';
import {
	notificationsConfig,
	publicationSigner,
	type PublicationSigning,
} from '#lib/push/sources.js';
import {NEW_GREETING} from '#lib/onchain/notifier/greetings.js';
// a type only, so the services may read this module (`with/messaging` does)
// without an import cycle
import type {ServicesMembers} from './services.js';
import type {Component} from 'svelte';
import type {ConnectionFlowViews} from '#lib/core/connection/connection-flow-state.js';
import type {TypedDeployments} from '#lib/deployments-store.js';
import type {CoreServices} from './core.js';
import type {SignerGrant} from '#lib/ui/delegation/grant.js';

/**
 * WHAT THIS APP'S BROWSER KEY IS FOR, in this app's own words.
 *
 * The demo posts greetings, so that is what it says. It lives HERE, in the half
 * a fork replaces, because it is the one piece of the authorisation copy that
 * is not true of every app: the template owns the sentences it lands in (see
 * ui/delegation/grant.ts), and they are shown in the two places where being
 * wrong is most expensive - the dialog asking the user to authorise a key, and
 * the account panel row saying what that key can do.
 *
 * It used to be written out inside those two shared files with "greetings" in
 * it, so every app on this tree inherited the demo's sentence. If you are
 * forking this template, this line is one of the few you MUST change.
 */
export const SIGNER_GRANT: SignerGrant = {action: 'post greetings'};

/**
 * THIS APP'S HALF OF THE CONTEXT. The part a fork replaces.
 *
 * `./core.ts` composes everything that is true of any app built on this
 * template, plus this branch's local-signer layer. This file is the greeting
 * demo, and it is the only one of the two a descendant is expected to rewrite.
 *
 * WHY THE SPLIT EXISTS, which is not tidiness. Descendants inherit `core.ts`
 * and merge it down forever, so it wants to differ as little as possible; they
 * REPLACE this file, so it wants to be separable. Keeping both in one function
 * meant every app carried the demo's composition interleaved with the parts it
 * actually needed, and a merge had to tell them apart line by line. It also
 * meant a descendant that HAD split (template-commit-reveal, into `core.ts` and
 * `game.ts`) could not merge from here at all: git compared its short composing
 * `index.ts` against an 800-line monolith, reported one conflict, and never
 * mentioned the file the changes actually belonged in.
 *
 * CORE BUILDS THIS, not the other way round, and the order is the reason.
 * `core.ts` calls the factory partway through its own construction, because the
 * app needs the connection and accountData, and core's refresh wiring and RPC
 * health then need the app's chain reads. Two passes in one direction, rather
 * than a cycle. See the injection point in `core.ts`.
 *
 * REACHED THROUGH THE `#app-specific` IMPORT, never by path (see the `imports` of web/package.json).
 * The framework imports `#app-specific`, so an app whose half lives elsewhere (a
 * game keeps it beside its own code) points the alias there and no framework
 * file is edited. What the alias must provide is what this module exports:
 * `createAppContext`, `AppMembers`, `SIGNER_GRANT`, `operationScope`,
 * `delegationRegistry`, `MAIN_PAGE`, `APP_OVERLAYS`, `CONNECTION_FLOW_VIEWS`
 * and (`with/messaging`) `MESSAGING_NAMESPACE`. It may also export
 * `MESSAGING_LAUNCHER` (`with/messaging`): whether the messaging launcher shows,
 * and in which corner (`./messaging-launcher.ts`), as it is when absent, as
 * here. Beside it, `#app-specific/e2e`
 * names the module the e2e suites read this app's pages from
 * (`web/e2e/routes.ts` here).
 *
 * IT MAY ALSO EXPORT `TOASTS`, where the toasts go and which operations raise
 * one (`./toasts.ts`): the bottom right, and all of them, when absent, as here;
 * and, for a build that gives its players an account (`PUBLIC_AUTO_ACCOUNT`),
 * `AUTO_ACCOUNT` (`./auto-account.ts`) and `DEVICE_LINK` (`./device-link.ts`).
 */
export function createAppContext(
	core: CoreServices,
	services: ServicesMembers,
): AppMembers {
	const {
		publicClient,
		deployments,
		account,
		accountData,
		chainFetchGate,
		connection,
	} = core;

	// The demo needs one field of the resolved chain configuration. It takes it
	// from `core.appConfig` rather than having core hand that field over, so an
	// app that needs a different one changes `./config.ts` and this line, and
	// never `./core.ts`.
	const config = {maxMessages: core.appConfig.maxMessages};

	const onchainState = createOnchainState({
		publicClient,
		deployments: deployments.get(),
		config,
		fetchGate: chainFetchGate,
	});

	const directViewState = createViewState({
		onchainState,
		operations: accountData.watchField('operations'),
		// Which address a pending greeting is filed under: it has to be the one the
		// CHAIN will report, or the optimistic entry never reconciles with the
		// confirmed one and sits in the list as a permanent duplicate.
		//
		// The ACCOUNT, because the demo sends `setMessageFor` through the signer
		// registered as its delegate, and the registry attributes the greeting to
		// the account rather than to whichever key signed the transaction.
		account,
		config: {
			...config,
			notFoundYetMs: notFoundYetMs(deployments.get().chain),
		},
	});

	// THE INDEXER, BESIDE the poll above, never instead of it:
	// how many greetings each account has sent, folded in a worker
	// (`#lib/onchain/indexer`), laid over the view as an optional field.
	// Behind its switch, `PUBLIC_INDEXER_ENABLED` (`#lib/indexer/switch.js`):
	// off, no worker starts and the view is the direct read (eth_call alone).
	// Read here, at composition, so importing this module reads no variable.
	const viewState = composeGreetingView({
		enabled: indexerEnabled(PUBLIC_INDEXER_ENABLED),
		viewState: directViewState,
		counts: () =>
			createGreetingCounts({
				provider: connection.provider as unknown as EIP1193Provider,
				deployments: deployments.get(),
				gate: chainFetchGate,
			}),
	});

	// PUSH NOTIFICATIONS (`with/push-notifications`): "notify me of new
	// greetings", the account's trigger at the trigger service, on this
	// subscription at the push server (`services.pushRegistration`, composed
	// beside this half by `./services.ts`), both proven by the key set connect
	// derives for this app (`#lib/push`, README.push-notifications.md). With
	// either service unset it says notifications are not configured.
	const {origin} = appOrigin(canonicalURL);
	const pushServer = {
		PUBLIC_PUSH_SERVER: resolveURLForThisPage(env.PUBLIC_PUSH_SERVER),
		PUBLIC_VAPID_PUBLIC_KEY: env.PUBLIC_VAPID_PUBLIC_KEY,
	};
	// "notify me of new greetings": the trigger service's sender here, and
	// the account's trigger there
	const notifications = createNotifications({
		config: core.ownWorld
			? notificationsConfig(
					{
						...pushServer,
						PUBLIC_NOTIFIER: resolveURLForThisPage(env.PUBLIC_NOTIFIER),
					},
					origin,
				)
			: undefined,
		kind: NEW_GREETING,
		sender: TRIGGERS_SENDER,
		registration: services.pushRegistration,
		// the registration's own account store: the trigger's state is about
		// the account it reports, by identity
		account: services.pushRegistration.account,
		signOwnership: publicationSigner(connection as PublicationSigning),
	});

	// `config` is not returned: it is this half's own construction detail, and
	// core neither uses it nor puts it in the context.
	return {onchainState, viewState, notifications};
}

/**
 * THE APP'S MAIN PAGE, named once for the inherited chrome that links to it:
 * the navbar's link (`name`) and the home page's button (`homeLink`), both to
 * `route`. Here it is the greetings demo. A descendant renames or moves its
 * main page HERE, in its own `#app-specific` module, and edits no shared file.
 * The e2e suites name the same page in `MAIN_PAGE` of the module
 * `#app-specific/e2e` names (`web/e2e/routes.ts` here); a descendant sets both.
 */
export const MAIN_PAGE = {
	name: 'Demo',
	route: '/demo/',
	homeLink: 'Check The Demo',
} as const;

/**
 * THE APP'S OWN APP-WIDE COMPONENTS, mounted once for the whole session by
 * `./AcrossPages.svelte`, before its modals (so below them): a theme, a page
 * tag, a development panel, a trace started under `?debug`. Each takes no
 * props and reads what it needs from the app context. A descendant lists its
 * own HERE, in its own `#app-specific` module, and edits no shared file. This
 * demo has none.
 */
export const APP_OVERLAYS: Component[] = [];

/**
 * THE APP'S OWN VIEWS FOR THE CONNECTION FLOW, by modal: handed to the flow of
 * the app's connection by `./AcrossPages.svelte` (`views`, whose contract is
 * the prop's comment in `#lib/core/connection/ConnectionFlow.svelte`). A modal
 * with no view is core's; a second connection's flow (a payment rail) is
 * always core's. This demo has none, so every modal is core's.
 */
export const CONNECTION_FLOW_VIEWS: ConnectionFlowViews = {};

/**
 * What this app adds to the app context. `Context` (see `./types.ts`) is the
 * framework's members plus these, read through `#app-specific`, so the framework
 * names no type of this app's.
 *
 * Core reads `onchainState` for refreshes and RPC health, and states what it
 * needs of it as `AppContext`; a store that falls short is a compile error
 * where `./index.ts` hands this factory to core.
 */
export type AppMembers = {
	onchainState: OnchainStateStore;
	viewState: CountedViewStateStore;
	/** "notify me of new greetings": this subscription and the account's trigger */
	notifications: Notifications;
};

/**
 * The app's conversations within missiv's domain (the page's host), which
 * `./services.ts` reads from here (`with/messaging`): a descendant names its
 * own.
 */
export const MESSAGING_NAMESPACE = 'greetings';

/**
 * The address that scopes local operation data: which of this app's contracts
 * a browser's operation records belong to.
 *
 * A FUNCTION OF THE TYPED DEPLOYMENTS, not a contract name, so naming a
 * contract the deployment does not have is a compile error here, in the app,
 * rather than a lookup in the framework that answers `undefined`.
 *
 * The contract should be one whose address is stable for the deployment's
 * lifetime (e.g. the main proxy), not its implementation, which changes on
 * every hot contract replacement.
 */
export function operationScope(deployments: TypedDeployments): `0x${string}` {
	return deployments.contracts.GreetingsRegistry.address;
}

/**
 * The contract this app's delegation lives in: whichever of its contracts
 * adopted `UsingDelegation`.
 *
 * WHICH contract is the one thing about delegation that is app-specific: the
 * entry points it exposes are fixed by the library, and their ABI comes from
 * the same package as the Solidity (see onchain/delegation). So an app that
 * replaces the demo points this at its own contract and changes nothing else.
 * Only an address crosses into the framework; what is called on it is typed by
 * `DELEGATION_ABI`, whichever contract implements it.
 *
 * Same rule as above about which address: the one that is stable for the
 * deployment (the proxy), not an implementation.
 */
export function delegationRegistry(
	deployments: TypedDeployments,
): `0x${string}` {
	return deployments.contracts.GreetingsRegistry.address;
}
