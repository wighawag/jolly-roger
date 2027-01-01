<script lang="ts">
	import type {
		AnyConnectionStore,
		UnderlyingEthereumProvider,
	} from '@etherplay/connect';
	import {untrack} from 'svelte';
	import {dev, getAppContext} from '#lib';
	import {
		connectionFlowSlots,
		createConnectionFlowState,
		type ConnectionFlowGuest,
		type ConnectionFlowViews,
	} from './connection-flow-state';
	import {CORE_VIEWS} from './flow';
	import type {ActivityLedger} from './wallet-activity';
	import type {SignInChoice} from './sign-in-choice';

	interface Props {
		connection: AnyConnectionStore<UnderlyingEthereumProvider>;
		/**
		 * Which connection this flow drives, for anything that must be per flow.
		 *
		 * An app can render more than one of these (a separate payment rail has its
		 * own connection, and a step needing the user must appear for it too), and
		 * an overlay's label IS its identity in the registry, so two flows sharing
		 * one label share one escape-hatch overlay.
		 */
		name?: string;
		/**
		 * The in-flight ledger for the connection THIS flow drives, when the app
		 * dispatches through it.
		 *
		 * INERT BY DEFAULT, and that default is the safe one rather than a
		 * convenience. The ledger is app-wide while a flow is per connection, so a
		 * flow handed the app's ledger reports the wallet as busy whenever ANY
		 * connection's wallet is: a second flow then puts an identical "confirm the
		 * request in your wallet" modal on screen for a request that is not its own,
		 * and offers an escape hatch whose `stopWaiting()` releases the OTHER
		 * connection's caller. Opting a flow in is one line at the call site; the
		 * failure is two identical modals and cross-talk between connections.
		 *
		 * THIS APP IS WHERE THAT WAS FOUND. It renders two flows, one for the
		 * account connection and one for the payment rail, and the second one is the
		 * one that takes the default (see context/AcrossPages.svelte and
		 * work/notes/findings/one-ledger-two-connections-two-wallet-modals.md).
		 */
		inFlight?: ActivityLedger;
		/**
		 * Whether a sign-in is kept on this device, asked where this flow signs
		 * in (see ./sign-in-choice). Only the connection the app signs in with
		 * has one.
		 */
		signInChoice?: SignInChoice;
		/**
		 * The site's canonical URL: what "Open in Wallet App" and "Copy URL" lead
		 * to in a packaged app, whose own address opens nowhere else
		 * (`./page-address`). Every flow of the app is given it.
		 */
		website?: string;
		/**
		 * Playing as a guest beside the other ways in, where the app offers it
		 * (`autoAccount.guest`). Only the connection the app signs in with has one.
		 */
		guest?: ConnectionFlowGuest;
		/**
		 * The app's own view for any of the flow's modals, by key (see
		 * `CONNECTION_FLOW_MODALS` in ./connection-flow-state for the keys and
		 * what each modal is). A modal with no view is core's, as before.
		 *
		 * THE CONTRACT. A view is a component given `{flow, open}`: `flow` is the
		 * flow's state and actions (`createConnectionFlowState`: which modal is
		 * open, what it says, `dismissable`, the escape hatch, connect, sign in,
		 * cancel, ...), the same store core's own views render from, and `open`
		 * is whether it should show now. It stays mounted while the flow is, like
		 * core's views, and draws its own surface (a modal, a popup), so it owns
		 * its stacking. While it shows, core's modal for that key is closed.
		 *
		 * Two options, by giving `{component, shows, covers}` instead of the bare
		 * component:
		 * - `shows`, a store: while false, the view hands the modal back to core's
		 *   (a designed frame that cannot be legible on a small screen, say).
		 * - `covers`, other keys: core's modals this view restates, closed while
		 *   it shows and only then (a designed signature screen hides core's
		 *   "confirm the request in your wallet" modal, which says the same
		 *   thing; elsewhere that modal still shows, with its Unlock).
		 *
		 * A view that refuses a click away while `$flow.dismissable` is false
		 * owes the user the escape hatch while `$flow.escapable`
		 * (`flow.askStopWaiting()`, or covering `stopWaiting` and asking the
		 * question itself): otherwise its only exit is a Cancel, which
		 * disconnects with a transaction in flight. Core's own views are held to
		 * this by test/lib/core/connection/escape-hatch-reachable.test.ts; an
		 * app's views are not checked, so the duty is the view's.
		 *
		 * An app that keeps core's views but frames them (its `#ui/dialog`) does
		 * not need a view for that. Core's dialogs say whether they can be closed
		 * (`data-dismissable` on the content) and which of their buttons is the
		 * way out (`data-dismiss`), and while `$flow.escapable` every dialog
		 * offering the escape hatch counts as closable, closing it asking
		 * `flow.askStopWaiting()` (`onClose` in core/ui/modal/modal.svelte).
		 * Core itself draws no X there.
		 *
		 * Structural, like `name`, `inFlight` and `signInChoice`: read once, when
		 * the flow mounts.
		 */
		views?: ConnectionFlowViews;
	}

	let {
		connection,
		name = 'connection',
		inFlight,
		signInChoice,
		website,
		guest,
		views,
	}: Props = $props();

	// `untrack` because all of these are STRUCTURAL: which connection this flow
	// is, whether the app dispatches through it, whether it asks to keep the
	// sign-in, and which views it renders. They
	// are decided by the call site once and cannot meaningfully change under a
	// mounted flow (a new overlay instance mid-life would abandon the one
	// currently open).
	const flow = untrack(() =>
		createConnectionFlowState(connection, {
			name,
			inFlight,
			overlays: getAppContext().overlays,
			dev: !!dev,
			signInChoice,
			website,
			guest,
		}),
	);
	$effect(() => flow.registerRenderer());

	const slots = untrack(() => connectionFlowSlots(flow, CORE_VIEWS, views));
</script>

<!-- Every modal, core's or the app's, in core's order: declaration order is
     stacking order within the system layer (core/ui/modal/modal.svelte). -->
{#each $slots as slot (`${slot.key}:${slot.core}`)}
	<slot.component {flow} open={slot.open} />
{/each}
