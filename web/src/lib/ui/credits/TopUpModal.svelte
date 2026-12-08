<script lang="ts">
	import * as Modal from '#lib/core/ui/modal/index.js';
	import {Button} from '#lib/shadcn/ui/button/index.js';
	import {Spinner} from '#lib/shadcn/ui/spinner/index.js';
	import Address from '#lib/core/ui/ethereum/Address.svelte';
	import AlertTriangleIcon from '@lucide/svelte/icons/alert-triangle';
	import CoinsIcon from '@lucide/svelte/icons/coins';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import {faucetConfigured} from '#lib/core/ui/faucet/index.js';
	import {useFaucet} from '#lib/core/capabilities/index.js';
	import {getAppContext} from '#lib';
	import {deployments} from '#lib/deployments-store.js';

	// Offered only when the app provides a faucet with an API or a link.
	const hasFaucet = faucetConfigured(useFaucet());

	// Every decision below (which methods exist, which step, how much, what it
	// buys, whether this also authorises the browser) is made in
	// ./top-up-flow.ts, which the context holds one of. This renders the answer.
	//
	// AND IT NO LONGER DECIDES WHAT THE PAYMENT IS FOR. That used to be a two-way
	// branch on `registering` - a flag meaning "this also authorises the browser"
	// which was being read as "this is an onboarding", i.e. one caller's purpose
	// standing in for every caller's. Both arms described an OUTCOME; neither
	// described what this dialog actually does, which is ask ONE question: who
	// pays. That question is the same every time, which is what makes the dialog
	// reusable, and a descendant that needed to ask it for a third reason had no
	// way to say so and wrote a second chooser instead. The words now arrive with
	// the run, in `$topUp.purpose`. See ./funding-purpose.ts.
	const {topUp, errorDetails} = getAppContext();
</script>

<!-- `dismiss`, not `cancel`: this fires on a click anywhere outside the dialog,
     and a wallet popup makes that click routine. See TopUpFlow.dismiss. -->
<!-- SYSTEM, because this is opened FROM the insufficient-funds modal, which is
     a system overlay, and it has to sit on top of the dialog whose button
     opened it.

     This is the bug that made `layer` a required prop. It named no layer, took
     the default (`'modal'`, one rank below `'system'`), and a layer is a
     stacking context - so it rendered UNDERNEATH the modal that opened it, and
     the user saw "Let this browser play for you" through the dialog covering it.
     AcrossPages declares this after the funds modal and said in a comment that
     the ordering was what put it on top; declaration order ranks modals within
     ONE layer and cannot reach across two, so it never did. Pinned by
     test/lib/core/ui/modal/top-up-over-funds.svelte.test.ts. -->
{#snippet consent()}
	<!-- IMMEDIATELY BEFORE THE WALLET OPENS, which is what the button
	     below does, so this is not a step of its own: a screen the user
	     reads and dismisses before reaching the one that acts just puts a
	     click between understanding and doing. Same shape and tone as the
	     sign-in modal (see core/connection/ConnectionFlow.svelte): what is
	     being signed, what it allows, what it does not, how to undo it. -->
	<div class="space-y-2" data-testid="delegation-consent">
		<p class="text-muted-foreground">
			{#if $topUp.silentSigner}
				<!-- The development burner signs from a key in this browser,
				     with no prompt at all. Promising one leaves the user
				     waiting for a window that never opens. -->
				This also signs a message saying that the key held by this browser may act
				for your account. Your development wallet signs it for you, so nothing will
				pop up.
			{:else}
				Your wallet will first ask you to sign a message. It says that the key
				held by this browser may act for your account.
			{/if}
		</p>
		<!-- WHAT THE KEY MAY AND MAY NOT DO, in the app's own terms. These
		     three lines were written out here with the greeting demo's words
		     in them, so every app on this tree told its users that the key
		     they were about to authorise was for posting greetings. The
		     sentences are the template's and the verb phrase inside them is
		     the app's: see ui/delegation/grant.ts. -->
		<ul
			class="list-disc space-y-1 pl-5 text-sm text-muted-foreground marker:text-muted-foreground"
			data-testid="delegation-consent-list"
		>
			{#each $topUp.consent as line (line)}
				<li>{line}</li>
			{/each}
		</ul>
		<p class="text-sm text-muted-foreground">
			Only sign this on websites you trust.
		</p>
	</div>
{/snippet}

<Modal.Root
	layer="system"
	openWhen={$topUp.open}
	onCancel={() => topUp.dismiss()}
>
	<Modal.Title>
		<span class="flex items-center gap-2">
			<!-- A NAME, mapped to a component here. The purpose is plain data built
			     in a `.ts` module, so it names its icon rather than importing one;
			     which glyph that is, is presentation and therefore this file's. -->
			{#if $topUp.purpose.icon === 'key'}
				<KeyRoundIcon class="h-5 w-5" />
			{:else}
				<CoinsIcon class="h-5 w-5" />
			{/if}
			{$topUp.purpose.headline}
		</span>
	</Modal.Title>

	<div class="space-y-4 py-4">
		{#if $topUp.phase === 'preparing'}
			<p class="flex items-center gap-2 text-muted-foreground">
				<Spinner class="h-4 w-4" />
				Working out how you can pay.
			</p>
		{:else if $topUp.phase === 'choosing'}
			<!-- WHY money is being asked for at all, which is the whole reason this
			     step is shown even when only one method can be used. One line from
			     the caller, no branch: what the payment is for is theirs to say. -->
			<p class="text-muted-foreground" data-testid="purpose-explanation">
				{$topUp.purpose.explanation}
			</p>

			<div class="flex flex-col gap-2" data-testid="payment-methods">
				<!-- Order is the order they are declared in ./payment-methods.ts, and
				     the first available one is the primary action: paying from the
				     account is one transaction and no second connection. -->
				{#each $topUp.methods as method (method.id)}
					<Button
						variant={method.id === $topUp.methods.find((m) => m.available)?.id
							? 'default'
							: 'outline'}
						class="h-auto w-full flex-col items-start gap-1 py-3 text-left whitespace-normal"
						disabled={!method.available}
						onclick={() => topUp.choose(method.id)}
						data-testid={`pay-with-${method.id}`}
					>
						<span class="font-medium">{method.label}</span>
						<span class="text-xs opacity-80">
							{method.available ? method.description : method.unavailableReason}
						</span>
					</Button>
				{/each}
			</div>
		{:else if $topUp.phase === 'unavailable'}
			<!-- A real, reachable state, not a bug: an account with no wallet, in a
			     browser with no wallet. Explained rather than hidden behind a
			     disabled button or a spinner that never ends. -->
			<p class="text-muted-foreground" data-testid="no-payment-method">
				{$topUp.explanation}
			</p>
		{:else if $topUp.phase === 're-authorise'}
			<!-- The credential that would have authorised this browser is missing or
			     spent. One remedy (sign in again, which is where credentials are
			     minted) and three different reasons, so the sentence comes from the
			     routing that decided it rather than from here. -->
			<p class="text-muted-foreground" data-testid="re-authorise">
				{$topUp.explanation}
			</p>
			<!-- SAID BEFORE THE BUTTON IS PRESSED, because it is the one thing here
			     that can leave the user worse off than they started: a new credential
			     is minted at sign-in, so signing in again means signing out first,
			     and a sign-in they abandon halfway leaves them signed out. -->
			<p class="text-sm text-muted-foreground">
				This signs you out first. If you stop halfway you will need to sign in
				again before you can carry on.
			</p>
		{:else if $topUp.phase === 'signing-in'}
			<p class="flex items-center gap-2 text-muted-foreground">
				<Spinner class="h-4 w-4" />
				Waiting for you to sign in again.
			</p>
		{:else if $topUp.phase === 'connecting'}
			<p class="flex items-center gap-2 text-muted-foreground">
				<Spinner class="h-4 w-4" />
				Choose the account to pay from.
			</p>
		{:else if $topUp.phase === 'claiming'}
			<p class="flex items-center gap-2 text-muted-foreground">
				<Spinner class="h-4 w-4" />
				Waiting for the funds to arrive.
			</p>
		{:else if $topUp.phase === 'failed'}
			<p class="text-muted-foreground">
				Nothing was charged. You can close this and try again.
			</p>
		{:else if $topUp.phase === 'empty'}
			{#if $topUp.method === 'faucet'}
				<!-- The faucet funds THIS BROWSER'S key, not the account: an account
				     that cannot send could not spend what it was given. -->
				<p class="text-muted-foreground" data-testid="faucet-explanation">
					The faucet sends free test funds to the key this browser holds.
					{#if $topUp.registering && $topUp.route === 'pre-signed'}
						That key then uses them to authorise itself, with the permission
						your account gave when you signed in.
					{:else if $topUp.registering}
						That key then uses them to authorise itself.
					{/if}
				</p>
				{#if $topUp.registering && $topUp.route === 'live-signature' && !$topUp.credentialHeld}
					{@render consent()}
				{/if}
			{:else}
				<p class="text-muted-foreground">
					The account you chose to pay from is empty, so there is nothing to
					transfer yet.
				</p>
			{/if}
			{#if $topUp.payer}
				<div class="rounded-lg bg-muted p-4">
					<span class="text-sm text-muted-foreground">
						{$topUp.method === 'faucet'
							? 'This browser’s key'
							: 'Paying account'}
					</span>
					<Address value={$topUp.payer} size="xs" mono />
				</div>
			{/if}
			{#if !hasFaucet}
				<p class="text-sm text-muted-foreground">
					No faucet is configured, so this account has to be funded elsewhere
					before you can continue.
				</p>
			{/if}
		{:else}
			<!-- The caller's words again, because this is a different screen from the
			     chooser and the user arrived at it by pressing a button, not by
			     scrolling. What they are paying for should not have to be remembered
			     from the previous step. -->
			<p class="text-muted-foreground" data-testid="purpose-explanation">
				{$topUp.purpose.explanation}
			</p>

			<!-- WHAT THE TRANSACTION DOES, which is not the same thing as what the
			     payment is FOR, and is the one part of this dialog that genuinely is
			     the flow's to say: `registering` and `route` are read off the chain
			     and the connection, so no caller could supply them and none should
			     be trusted to. This is additive to the purpose above rather than a
			     replacement for it: a user who asked to top up and is also, in the
			     same transaction, authorising this browser is owed both sentences. -->
			{#if $topUp.registering && $topUp.method === 'faucet'}
				<p class="text-muted-foreground">
					This browser's key now holds the faucet's funds, and sends the
					transaction that authorises it to act in your name, paying its own
					gas.
					{#if $topUp.route === 'pre-signed'}
						Your account already authorised this browser when you signed in, so
						there is nothing to sign.
					{/if}
				</p>
			{:else if $topUp.registering}
				<p class="text-muted-foreground">
					This same transaction authorises this browser to act in your name, and
					sends it the gas it needs to do so.
					{#if $topUp.route === 'direct'}
						<!-- Why no signature is coming. Without this the collapse looks
						     like a missing step: the user chose to pay with a wallet,
						     expected to sign something, and was shown a transaction. -->
						You are paying from the account you signed in with, so sending it is all
						the authorisation needed and there is nothing to sign.
					{:else if $topUp.route === 'pre-signed'}
						Your account already authorised this browser when you signed in, so
						there is nothing to sign.
					{/if}
				</p>
			{/if}

			{#if $topUp.registering && $topUp.route === 'live-signature' && !$topUp.credentialHeld}
				{@render consent()}
			{/if}

			{#if $topUp.fundsPending && $topUp.method !== 'faucet'}
				<!-- The money is on chain; the WALLET may not know yet. Sending is safe
				     (nonce ordering takes care of it) but the wallet has to agree before
				     it will sign, and one that is behind shows the old balance and
				     refuses. Saying so beats the user staring at a wallet claiming they
				     have nothing while this modal insists they do. Worded for both
				     causes: a wallet lagging the chain, and an app configured to read
				     from its own node rather than through the wallet. -->
				<p
					class="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400"
					data-testid="funds-pending"
				>
					<AlertTriangleIcon class="mt-0.5 h-4 w-4 shrink-0" />
					<span>
						The funds have arrived, but your wallet may still be showing the
						older balance. If it says you cannot afford this, give it a few
						seconds and try again.
					</span>
				</p>
			{/if}

			<div class="space-y-2 rounded-lg bg-muted p-4">
				{#if $topUp.method === 'faucet'}
					<!-- No amount: the key sends nothing on, it only pays its gas. -->
					{#if $topUp.payer}
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground">Sent by:</span>
							<Address value={$topUp.payer} size="xs" mono />
						</div>
					{/if}
				{:else}
					{#if $topUp.creditsText}
						<div class="flex justify-between">
							<span class="text-muted-foreground">You get:</span>
							<span class="font-mono">{$topUp.creditsText} credits</span>
						</div>
					{/if}
					<div class="flex justify-between">
						<span class="text-muted-foreground">Cost:</span>
						<span class="font-mono">
							{$topUp.valueText}
							{$deployments.chain.nativeCurrency.symbol}
						</span>
					</div>
					{#if $topUp.payer}
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground">Paid by:</span>
							<Address value={$topUp.payer} size="xs" mono />
						</div>
					{/if}
				{/if}
			</div>
		{/if}

		{#if $topUp.error}
			<p class="flex items-start gap-2 text-sm text-destructive">
				<AlertTriangleIcon class="mt-0.5 h-4 w-4 shrink-0" />
				<span class="min-w-0 wrap-anywhere">{$topUp.error}</span>
				{#if $topUp.details}
					<button
						class="underline"
						onclick={() => errorDetails.show($topUp.details ?? '')}
					>
						Details
					</button>
				{/if}
			</p>
		{/if}
	</div>

	<Modal.Footer>
		<!-- EVERY phase offers a way out. A footer that renders nothing leaves a
		     modal with only its close cross, which is what the connecting step did
		     when a wallet failed to connect: a spinner, an error, and no way to
		     retry. -->
		{#if $topUp.phase === 'preparing' || $topUp.phase === 'connecting' || $topUp.phase === 'signing-in' || $topUp.phase === 'claiming'}
			{#if $topUp.error}
				<!-- The SAME purpose, because this is a retry of the run the user is
				     looking at, not a new errand: re-deriving one here would be this
				     file deciding what the payment is for all over again. -->
				<Button
					class="flex-1"
					onclick={() => topUp.start($topUp.purpose)}
					disabled={$topUp.busy}
				>
					Try again
				</Button>
			{/if}
			<Button variant="outline" onclick={() => topUp.cancel()}>Cancel</Button>
		{:else if $topUp.phase === 'choosing'}
			<Button variant="outline" class="w-full" onclick={() => topUp.cancel()}>
				Cancel
			</Button>
		{:else if $topUp.phase === 'unavailable'}
			<Button variant="outline" class="w-full" onclick={() => topUp.cancel()}>
				Close
			</Button>
		{:else if $topUp.phase === 're-authorise'}
			<!-- A user gesture, which is what makes it safe to open a popup from:
			     signing in may need one, and a browser blocks a popup that was not
			     asked for by a click. -->
			<Button
				class="flex-1"
				onclick={() => topUp.reauthorise()}
				disabled={$topUp.busy}
				data-testid="re-authorise-confirm"
			>
				Sign in again
			</Button>
			<Button variant="outline" onclick={() => topUp.cancel()}>Cancel</Button>
		{:else if $topUp.phase === 'empty'}
			{#if $topUp.claimed}
				<!-- The claim already returned, and it returns once its transaction is
				     in. So this re-READS rather than claiming again: claiming twice
				     would ask the faucet for money it has already sent. -->
				<Button
					class="flex-1"
					onclick={() => topUp.refresh()}
					disabled={$topUp.busy}
				>
					Continue
				</Button>
			{:else if hasFaucet}
				<Button
					class="flex-1"
					onclick={() => topUp.claim()}
					disabled={$topUp.busy}
				>
					{$topUp.method === 'faucet' &&
					$topUp.registering &&
					$topUp.route === 'live-signature' &&
					!$topUp.credentialHeld
						? 'Sign and get funds'
						: 'Get funds from the faucet'}
				</Button>
			{/if}
			<Button variant="outline" onclick={() => topUp.back()}>Back</Button>
			<Button variant="outline" onclick={() => topUp.cancel()}>Cancel</Button>
		{:else if $topUp.phase === 'failed'}
			<Button variant="outline" class="w-full" onclick={() => topUp.cancel()}>
				Close
			</Button>
		{:else if $topUp.phase === 'ready' || $topUp.phase === 'sending'}
			<Button
				class="flex-1"
				onclick={() => topUp.confirm()}
				disabled={$topUp.busy}
				data-testid="confirm-top-up"
			>
				{#if $topUp.busy}<Spinner class="h-4 w-4" />{/if}
				{$topUp.registering &&
				$topUp.route === 'live-signature' &&
				!$topUp.credentialHeld
					? 'Sign and pay'
					: 'Continue'}
			</Button>
			<Button
				variant="outline"
				onclick={() => topUp.cancel()}
				disabled={$topUp.busy}
			>
				Cancel
			</Button>
		{/if}
	</Modal.Footer>
</Modal.Root>
