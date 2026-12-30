/**
 * Where this app is composed.
 *
 * Everything under `core/` is written to not know which app it is running in,
 * so somebody has to hand the pieces to each other and supply the framework's
 * answers. That is this file, and keeping it OUT of `core/` is what lets the
 * rule in `test/framework-boundary.test.ts` be true: a composition root may
 * import `./kit/*` and the environment, and a reusable building block may not.
 *
 * At the root template this file lived at `core/config.ts` until it was moved
 * here; this repo made the same move in 91ef28b, five hundred commits earlier.
 */
import {createRouteHandler} from './kit/paths';
import {
	getHashParamsFromLocation,
	getParamsFromLocation,
} from './core/utils/web/url';

import {createServiceWorker} from '#lib/core/service-worker/index.js';
import {resolvePath} from './kit/paths';
import {openFromNotification} from './kit/notification-navigation';
import {pushHandoffs} from './push-handoffs';
import {createNotificationsService} from './core/notifications';
import {createPackagedPush} from './push/packaged';
import {createRecipientLabels} from './push/recipient-label';
import {createInstallOffer} from './core/install';
import {createContext} from 'svelte';
import type {Context} from './context/types';
import type {SendingIndicatorPlacement} from './ui/in-flight/sending';
import * as env from '#lib/kit/env.js';
import {
	PUBLIC_USE_INTERNAL_EXPLORER,
	PUBLIC_FAUCET_API,
	PUBLIC_FAUCET_LINK,
} from '#lib/kit/env.js';
import {deployments, type AugmentedChainInfo} from './deployments-store';
import {createBlockExplorer} from './core/utils/ethereum/blockExplorer';
import {createFaucet} from './core/ui/faucet/faucet';

export const hashParams = getHashParamsFromLocation();

const {params: paramFromLocation} = getParamsFromLocation();
export const {isParentRoute, isSameRoute, route, params} = createRouteHandler(
	paramFromLocation,
	{
		// DECLARED HERE SO NAVIGATION PRESERVES THEM, and for no other reason.
		//
		// Nothing in this codebase READS `debug`, `debugLevel`, `traceLevel` or
		// `debugLabel`: they are parsed by the inline named-logs script at the top
		// of `src/app.html`, before any module runs. Listing them here only keeps
		// them attached across navigation, so a debugging session survives a link.
		//
		// Do not conclude from the absence of a reader that logging is unwired and
		// call `hook()` from a module. `hook()` (named-logs' own export; the
		// `hookup()` in named-logs-console is a different package, not a
		// dependency here) assigns `globalThis._logFactory`, so it installs a
		// second, freshly defaulted factory over the one app.html built and
		// silently undoes whatever the URL asked for. `web/README.md` has the
		// parameters, their defaults, and the reason `?debug=*` alone shows
		// nothing.
		globalQueryParams: [
			'dev',
			'transactions',
			'debug',
			'debugLevel',
			'traceLevel',
			'debugLabel',
			'eruda',
			'tx-observer',
			'burner',
		] as const,
		// Dynamic routes that need hash-based URLs on path-based IPFS gateways
		dynamicRoutes: [
			{
				pattern: /^(\/explorer\/tx\/)(0x[a-fA-F0-9]+)\/?$/,
				basePath: '/explorer/tx/',
			},
			{
				pattern: /^(\/explorer\/address\/)(0x[a-fA-F0-9]+)\/?$/,
				basePath: '/explorer/address/',
			},
		],
	},
);

export const dev = params.dev || import.meta.env.DEV;

// Runtime override for the burner wallet (see context/burner.ts). Preserved
// across navigation because `burner` is a global query param above.
export {parseBurnerParam} from './context/burner';
import {parseBurnerParam as _parseBurnerParam} from './context/burner';
export const burnerOverride = _parseBurnerParam(params.burner);

/**
 * MODULE SCOPE, deliberately, and the reason is ordering rather than taste.
 *
 * There is exactly one service worker registration per page, and it has to be
 * claimed EARLY: `routes/+layout.ts` registers it from module scope, because a
 * controlling worker's queued messages are flushed right after
 * `DOMContentLoaded` and a registration that waits for the app context to be
 * built would miss them (see the comment there). A per-context instance could
 * not exist yet at that moment.
 *
 * The same goes for notifications, which the worker feeds.
 *
 * This is NOT a licence for module-level state in general. The test is whether
 * the thing is genuinely process-scoped, like a browser registration, or
 * whether it belongs to a session, an account or a page, in which case it goes
 * in the app context and dies with it. ADR-0004 (`work` branch) records what
 * the second kind costs when it gets this wrong.
 */
export const notifications = createNotificationsService();
// with/push-notifications: a posted push for another account says so (QA F22,
// `#lib/push/recipient-label.js`); the app context tells it who is signed in
export const pushRecipients = createRecipientLabels(
	notifications,
	typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined,
);
// with/push-notifications: in a packaged app, the shell's push in the place of
// the worker's (`#lib/push/packaged.js`); undefined on the website
export const packagedPush = createPackagedPush({
	navigateTo: openFromNotification,
	show: pushRecipients.addPushed,
});
export const serviceWorker = createServiceWorker(
	{resolvePath, navigateTo: openFromNotification},
	pushRecipients.notifications,
	// a push's hand-off the page read from its URL (`src/hooks.client.ts`),
	// published as a click with the worker's (QA F23)
	pushHandoffs.reads,
);

/**
 * The menu's offer to install the app (`core/install`): Chromium's own install
 * prompt, or on iPhone and iPad the Add to Home Screen steps (demo-fixes DF9).
 * MODULE SCOPE for the reason above: the browser fires `beforeinstallprompt`
 * once, early, and a listener added with the app context would miss it.
 *
 * A descendant adjusts it HERE, as `sendingIndicator` below:
 * `browserPrompt: false` leaves installing to the browser's own UI,
 * `homeScreenSteps: false` drops the iPhone and iPad steps; both off, the menu
 * shows no install row.
 */
export const installOffer = createInstallOffer(
	typeof window !== 'undefined' ? window : undefined,
	{browserPrompt: true, homeScreenSteps: true},
);

/**
 * Where the "sending..." indicator goes, or whether it goes anywhere.
 *
 * HERE RATHER THAN IN THE LAYOUT, for the reason `+layout.svelte` gives about
 * the identity constants it imports instead of spelling out: that file is the
 * most-edited in the template, so a choice parked in its markup costs a merge
 * conflict to every fork that makes a different one. A descendant flips this
 * line; `main` keeps editing the layout around it.
 *
 * See `SendingIndicatorPlacement` for what each value means, and in particular
 * for what `'none'` does NOT turn off.
 */
export const sendingIndicator: SendingIndicatorPlacement = 'floating';

/**
 * Where `Address` and `TransactionHash` link to: this app's explorer when
 * `PUBLIC_USE_INTERNAL_EXPLORER` is `true`, and the deployed chain's block
 * explorer when it names one, both read at each call. Provided by routes/+layout.svelte as the
 * `block-explorer` capability, so `core/ui/ethereum/` knows neither the
 * environment nor the deployments. Reading at each call follows HMR and a
 * moved deployments store, and keeps this module's import free of reads (a
 * test that mocks `#lib/kit/env.js` without this variable still imports it).
 */
export const blockExplorer = createBlockExplorer({
	// Augmented: `blockExplorers` is optional there, and a generated chain that
	// names none (a local node) would share no property with the explorer's type.
	chain: () => deployments.get().chain as AugmentedChainInfo,
	internal: () => PUBLIC_USE_INTERNAL_EXPLORER === 'true',
});

/**
 * Where an empty account is funded from: the faucet's API, else its page.
 * Provided by routes/+layout.svelte as the `faucet` capability, so
 * `core/ui/faucet` reads neither the environment nor the deployments. Read at
 * each call, as the block explorer's configuration is, and for the same reasons.
 */
export const faucet = createFaucet({
	api: () => PUBLIC_FAUCET_API,
	link: () => PUBLIC_FAUCET_LINK,
});

const [getAppContextFunction, setAppContext] = createContext<() => Context>();

const getAppContext = () => getAppContextFunction()();
export {getAppContext, setAppContext};

// Dev/debug: attaching to globalThis for console access
(globalThis as any).env = env;
// Dev/debug: attaching to globalThis for console access
(globalThis as any).vite_env = import.meta.env;

// HMR cleanup: Remove service worker listeners when module is hot-replaced in dev
// This prevents listener accumulation during development
if (import.meta.hot) {
	import.meta.hot.dispose(() => {
		serviceWorker.cleanup();
	});
}
