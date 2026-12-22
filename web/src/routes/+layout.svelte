<script lang="ts">
	import '../app.css';

	import {version} from '$app/env';
	import {
		serviceWorker,
		notifications,
		params,
		route,
		sendingIndicator,
		blockExplorer,
		faucet,
	} from '#lib';
	import {
		provideRoute,
		provideENS,
		provideBlockExplorer,
		provideFaucet,
		provideDocumentLocation,
	} from '#lib/core/capabilities/index.js';
	import Notifications from '#lib/core/notifications/Notifications.svelte';
	import VersionAndInstallNotfications from '#lib/core/service-worker/VersionAndInstallNotfications.svelte';
	import NavigationProgress from '#lib/components/NavigationProgress.svelte';

	import {createContext} from '#lib/context/index.js';
	import Context from '#lib/context/Context.svelte';
	import InitError from '#lib/context/InitError.svelte';
	import Navbar from '#lib/ui/navbar/navbar.svelte';
	import SurfaceNavbar from '#lib/ui/navbar/SurfaceNavbar.svelte';
	import SendingIndicator from '#lib/ui/in-flight/SendingIndicator.svelte';
	import {sendingIndicatorSlot} from '#lib/ui/in-flight/sending.js';
	import {createENSService} from '#lib/core/ens/index.js';
	import {PUBLIC_ENS_NODE_URL} from '#lib/kit/env.js';
	import {Toaster} from '#lib/shadcn/ui/sonner/index.js';
	import AcrossPages from '#lib/context/AcrossPages.svelte';
	import {toasts} from '#lib/context/toasts.js';
	import AppShell from '#lib/core/ui/AppShell.svelte';
	import {chromeFor} from '#lib/ui/chrome.js';
	import {theme} from '#lib/theme.js';
	import {LAYERS} from '#lib/core/ui/layers.js';
	import KitNavigation from '#lib/kit/KitNavigation.svelte';
	import {ModeWatcher} from 'mode-watcher';
	import {navigating, page} from '$app/state';
	import {onMount} from 'svelte';
	// Identity, from the one file that holds it. Deliberately NOT written as
	// literals here: this layout is the most-edited file in the template, so a
	// constant parked in it costs a merge conflict to every fork that changes it
	// (the `website` branch paid four for this one line). Empty means no link.
	import {repoURL, communityURL} from '../web-config.json';

	let {children} = $props();

	// Built once, synchronously, on the server as well as in the browser: every
	// service idles when browser APIs are absent, so the page (and its metadata)
	// prerenders instead of waiting behind a splash. Readiness arrives through
	// the stores. See ADR-0002 (`work` branch).
	const context = createContext();

	// WHICH CHROME THIS SURFACE GETS, which is the app's unless the page being
	// shown declared its own. The decision is `chromeFor`'s and nothing is decided
	// here: see `#lib/ui/chrome.js` for the test that settles it (whether the
	// chrome's claims are still TRUE of what the player is looking at) and why a
	// declaration lives on the route's page data rather than in this file.
	const surface = $derived(chromeFor(page.data));

	// Set when the app cannot run at all. Env-derived reasons are known at
	// construction (so the error also prerenders); the `?burner=true` one is
	// raised from start(), which swaps the app out for the error screen.
	const {fatal} = context.context;

	// Provide ambient capabilities to core UI components.
	provideRoute(route);
	// Where the document is, for the parts that must know during SSR (page
	// metadata). Getters, so components reading them track `page` as if they had
	// read it themselves, without importing the framework.
	provideDocumentLocation({
		pathname: () => page.url.pathname,
		version: () => version,
	});
	// ENS is optional: provide it only when an ENS RPC is configured. An empty
	// PUBLIC_ENS_NODE_URL disables ENS entirely (useENS() then returns undefined
	// and all ENS-aware components stay inert).
	if (PUBLIC_ENS_NODE_URL)
		provideENS(createENSService({nodeURL: PUBLIC_ENS_NODE_URL}));
	provideBlockExplorer(blockExplorer);
	provideFaucet(faucet);
	// After <ModeWatcher>'s own onMount (a child mounts first): see core/theme.
	onMount(theme.enforce);
</script>

<!-- dark on <html>, and color-scheme with it, as `theme` in web-config.json says: see the template's layout and core/theme -->
<ModeWatcher {...theme.modeWatcher} />

{#if $fatal}
	<InitError message={$fatal} />
{:else}
	<Context {context}>
		<!-- Wires SvelteKit to the navigation service the context holds, and
		     provides it as a capability. First, so anything below can rely on the
		     app knowing where it is. Renders nothing. -->
		<KitNavigation />
		<!-- THE HEIGHT SHELL. What it guarantees, why the navbar is out of flow and
		     what an app-shell scroller would cost are all in
		     `core/ui/AppShell.svelte`, deliberately: this file is the most-edited in
		     the template, so rationale parked here conflicts with every descendant
		     that ever touched it.

		     WHICH bars exist is `ui/chrome.ts`, for the same reason. Adding one is a
		     line there, not an edit here. -->
		<AppShell
			chrome={surface.bars}
			floating={surface.floating}
			routeId={() => page.route.id}
		>
			{#snippet navbar()}
				<SurfaceNavbar navbar={surface.navbar}>
					{#snippet appNavbar()}
						<!-- The framework's answers, handed to components that must not ask
						     for themselves. Getters, so reading them inside those components
						     tracks `page`/`navigating` as if they had. See
						     src/lib/kit/README.md. -->
						<Navbar
							{repoURL}
							{communityURL}
							currentPath={() => page.url.pathname}
						/>
					{/snippet}
				</SurfaceNavbar>
			{/snippet}

			{@render children()}
		</AppShell>

		<!-- Outside the shell: everything it renders is a portal or a fixed-position
		     surface, so it has no business being a row in the column. -->
		<AcrossPages />
	</Context>
{/if}

<!--
	OVERLAY LAYERS.

	Every floating surface goes in one of these, and the ORDER IS DECIDED BY THE
	NUMBERS IN app.css (`--z-layer-*`), not by the order written here: each layer
	is a stacking context, so a surface's own z-index (shadcn's `z-50`, sonner's
	`999999999`) only ranks it against its layer-mates.

	The containers are rendered from `core/ui/layers.ts`, the same list that tells
	components which layer to target, so a layer cannot exist as a portal target
	with no container to land in (or the reverse). Four of them stay empty for
	exactly that reason: they are PORTAL TARGETS, addressed by id from
	`core/ui/modal/modal.svelte` (which addresses TWO of them, the modal layer and
	the system layer above it), the navbar drawer and the popover/select contents.
	A component that forgets to name its target does not land here, and then its
	paint order is an accident of where it sits in the tree, which is how the
	drawer once covered every modal.

	The rest hold app-owned surfaces, supplied below as snippets keyed by layer
	name. Written as snippets rather than as hand-placed divs so that the list
	stays the only place a layer is declared: a surface whose layer was deleted
	simply never renders, instead of quietly painting in the root stacking context
	above everything.
-->
{#snippet noticeLayer()}
	<VersionAndInstallNotfications
		{serviceWorker}
		classes={{
			region:
				'bg-background bg-[repeating-linear-gradient(45deg,transparent,transparent_10px,var(--color-muted)_10px,var(--color-muted)_20px)]',
		}}
	/>
{/snippet}

{#snippet toastLayer()}
	<Toaster position={toasts().position} richColors closeButton />
	<Notifications {notifications} />
{/snippet}

{#snippet progressLayer()}
	<!-- not a shallow navigation (an overlay's history entry), which Kit 3 reports
	     through `navigating` too and 2.x's pushState did not: nothing loads -->
	<NavigationProgress
		isNavigating={() => !!navigating.to && !navigating.shallow}
	/>
	<!-- HERE RATHER THAN IN THE TOAST LAYER, which is where it started. A system
	     modal (the wallet-action prompt) sits above the toast layer and dims what
	     is under its backdrop, so the one sentence explaining what leaving the
	     page would cost was greyed out exactly while the user was being held by a
	     modal, which is when they are most likely to give up and reload. Both are
	     views of the SAME fact, a dispatch being awaited, so neither can be said
	     to interrupt the other. See the layer's `holds` in core/ui/layers.ts.

	     The ledger is passed in because this is OUTSIDE `<Context>`: a layer
	     container is a sibling of it, so there is no app context to ask here. -->
	{#if sendingIndicatorSlot(sendingIndicator) === 'overlay'}
		<SendingIndicator
			inFlight={context.context.inFlight}
			placement="floating"
		/>
	{/if}
{/snippet}

{#each LAYERS as layer (layer.id)}
	<div id={layer.id} data-layer={layer.name}>
		{#if layer.name === 'notice'}{@render noticeLayer()}{:else if layer.name === 'toast'}{@render toastLayer()}{:else if layer.name === 'progress'}{@render progressLayer()}{/if}
	</div>
{/each}
