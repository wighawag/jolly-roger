<script lang="ts">
	import {onMount} from 'svelte';
	import DefaultHead from '../../lib/metadata/DefaultHead.svelte';
	import Context from '#lib/context/Context.svelte';
	import InWorld from '#lib/context/InWorld.svelte';
	import {Spinner} from '#lib/shadcn/ui/spinner/index.js';
	import AlertCircleIcon from '@lucide/svelte/icons/alert-circle';
	import {route} from '#lib';
	import {
		enterOfflineWorld,
		offlineWorld,
		offlineWorldClaim,
		offlineWorldReset,
		startAFreshOfflineWorld,
		takeTheOfflineWorldOver,
	} from '#lib/offline.js';
	import WorldInAnotherTab from '#lib/ui/embedded-chain/WorldInAnotherTab.svelte';
	import StartAFreshChain from '#lib/ui/embedded-chain/StartAFreshChain.svelte';
	import Demo from '../demo/+page.svelte';

	// THE ROUTE IS THE CHOOSING AND NOTHING ELSE. Booting a chain, running a
	// deploy and handing the player a wallet are all in `#lib/offline.js`, which
	// is in turn composition over `#lib/embedded/index.js`. A descendant of this
	// template deletes the demo routes it inherits, so anything world-building
	// written in this file would be thrown away by the repos that most want it.
	//
	// ENTERED RATHER THAN STARTED: the world is claimed first, so a second tab
	// on this page is refused instead of booting a second copy of the chain.
	onMount(() => {
		void enterOfflineWorld();
	});
</script>

<DefaultHead title={'Offline Demo - a chain in this tab'} />

<!-- THE CLAIM FIRST, AND ABOVE THE WORLD. While another tab has the world, or
     while this tab is handing it over, the world's branch must not render: that
     is what unmounts it, and stops its writers, before it is let go of. -->
{#if $offlineWorldClaim.step === 'Refused' || $offlineWorldClaim.step === 'Waiting' || $offlineWorldClaim.step === 'LettingGo'}
	<WorldInAnotherTab
		claim={offlineWorldClaim}
		onTakeOver={() => void takeTheOfflineWorldOver()}
		home={route('/')}
	/>
{:else if $offlineWorldReset.step === 'Resetting'}
	<!-- AND THE RESET BEFORE THE WORLD, for the same reason: rendering this in
	     its place is what unmounts the world before it is stopped and forgotten.
	     The page then reloads into a fresh chain (see `#lib/embedded/reset.js`). -->
	<div
		data-testid="starting-fresh-chain"
		class="container mx-auto flex max-w-2xl flex-col items-center gap-3 px-4 py-24 text-center"
	>
		<Spinner class="size-6" />
		<p class="text-sm text-muted-foreground">Starting a fresh chain&hellip;</p>
	</div>
{:else if $offlineWorld.step === 'Ready'}
	<!-- A NESTED PROVIDER, which is the whole mechanism in one element.
	     `setAppContext` is svelte's `setContext`, so this shadows the app's
	     context for THIS SUBTREE only: the page below runs against the chain in
	     the tab while the navbar above still describes the remote one.

	     AND THE CHROME ABOVE IS THE APP'S BY CHOICE, which is what this comment
	     used to call a bug. It is now a decision this route is entitled to make,
	     and there are two cases to be in (see ADR-0009 on the `work` branch, and
	     `#lib/ui/chrome.js`). The test is not whether a world is embedded or full
	     screen: it is whether the chrome's CLAIMS REMAIN TRUE of the surface the
	     player is looking at.

	     THIS DEMO IS IN THE FIRST CASE, so it declares nothing. The page is still
	     this app's, showing one panel that happens to run against a chain in the
	     tab, and the account, the balance and the RPC state up there are the app's
	     own and all true - the player is watching a demonstration, not playing as
	     somebody the world invented. Replacing the chrome here would DELETE three
	     true answers from a page that has them.

	     The other case is a world that OWNS the page: the chrome then appears to
	     describe the world, the account on screen is one the world generated, and
	     a player who met the online version first reads it as "my account
	     changed". That surface declares a chrome of its own.
	     `template-commit-reveal`'s `/offline` is the worked example, and is where
	     the first consumer of this mechanism lives. -->
	<Context context={$offlineWorld.context}>
		<!-- IN THE USER'S WORDS: "world" is the code's term (ADR-0009,
		     `#lib/embedded/index.js`), not one a visitor should meet (QA F8). -->
		<div
			data-testid="offline-demo-banner"
			class="border-b border-dashed border-muted-foreground/40 bg-muted/40 px-4 py-2 text-center text-sm"
		>
			This demo runs on a test chain inside this tab (chain id
			<code data-testid="offline-chain-id">{$offlineWorld.world.chainId}</code
			>), saved in this browser. The account and balance in the navbar are your
			real ones, not this chain's.
			<StartAFreshChain
				thing="everything on it: its greetings, its account and its balance"
				onConfirm={() => void startAFreshOfflineWorld()}
			/>
		</div>
		<!-- NO CONNECTION FLOW HERE, AND THAT IS THE POINT RATHER THAN AN
		     OMISSION. A flow exists to relay a wallet's questions to the player:
		     which wallet, which account, approve this. A wallet this world
		     GENERATED has no questions - one wallet, one account, and it signs
		     without asking - so mounting one produces three modals that flash
		     past describing decisions nobody is making. Measured: with a flow,
		     "Waiting for Wallet Connection", "Please Accept Connection Request"
		     and "Getting your transaction ready" all appear between click and
		     confirmation; without one, none do and the send is unaffected.

		     An earlier version DID mount one, because without it the world's
		     `ensureConnected()` had no picker and hung. That was true while the
		     world inherited the page's wallets; it stopped being true when the
		     world started bringing its own. Both facts are worth keeping: a
		     nested world that uses the PLAYER's wallet needs its own flow, and
		     one that brings its own must not have it.

		     RE-TESTED against @etherplay/connect 0.14.0, which acts on the
		     wallet's `autoApproves` declaration by not announcing a pending
		     request for it. That removes ONE of the two: "Getting your
		     transaction ready" is gone, because nothing is announced to be
		     waited on. "Waiting for Wallet Connection" and "Please Accept
		     Connection Request" still flash, because those are the flow
		     rendering the CONNECT STEP rather than a request, and connecting a
		     wallet that answers itself is instantaneous. So the flow stays
		     unmounted here, and the remaining half is worth fixing where it
		     lives: a flow could skip the connect modal for a wallet whose
		     `walletPrompts(info)` is false, since there is nothing for the user
		     to accept. -->
		<Demo />
		<!-- The app-wide overlays, bound to THIS world's context: the ones in the
		     layout speak for the app's. See `#lib/context/InWorld.svelte`. -->
		<InWorld />
	</Context>
{:else if $offlineWorld.step === 'Failed'}
	<div class="container mx-auto max-w-2xl px-4 py-16">
		<div
			class="flex items-start gap-3 rounded-lg border border-destructive/50 p-4"
		>
			<AlertCircleIcon class="mt-0.5 size-5 shrink-0 text-destructive" />
			<div class="min-w-0">
				<p class="font-semibold">The test chain did not start.</p>
				<p class="mt-1 text-sm wrap-anywhere text-muted-foreground">
					{$offlineWorld.error}
				</p>
				<!-- A chain that will not boot is the one most worth throwing away. -->
				<div class="mt-3">
					<StartAFreshChain onConfirm={() => void startAFreshOfflineWorld()} />
				</div>
			</div>
		</div>
	</div>
{:else}
	<div
		class="container mx-auto flex max-w-2xl flex-col items-center gap-3 px-4 py-24 text-center"
	>
		<Spinner class="size-6" />
		<p class="text-sm text-muted-foreground">
			{$offlineWorld.step === 'Booting'
				? $offlineWorld.what
				: 'starting a chain in this tab'}&hellip;
		</p>
		<p class="max-w-md text-xs text-muted-foreground">
			A chain is being created in this browser and the app's own deploy scripts
			are being run against it. Nothing leaves the tab.
		</p>
	</div>
{/if}
