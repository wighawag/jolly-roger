<script lang="ts">
	import {getAppContext, route} from '#lib';
	import {bigIntReplacer} from '#lib/core/utils/format/json.js';
	import * as Card from '#lib/shadcn/ui/card/index.js';
	import {Badge} from '#lib/shadcn/ui/badge/index.js';
	import {Button} from '#lib/shadcn/ui/button/index.js';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CircleXIcon from '@lucide/svelte/icons/circle-x';
	import CircleQuestionMarkIcon from '@lucide/svelte/icons/circle-help';
	import SearchIcon from '@lucide/svelte/icons/search';
	import type {OnchainOperation} from '#lib/account/AccountData.js';
	import {notFoundYetMs, operationAsShown} from '#lib/account/not-found-yet.js';
	import type {Readable} from 'svelte/store';
	import {pendingOperationOverlay} from '#lib/ui/pending-operation/index.js';
	import DebugButton from '#lib/debug/solidity/DebugButton.svelte';
	import TransactionHash from '#lib/core/ui/ethereum/TransactionHash.svelte';
	import {
		getOperationName,
		getOperationStatusInfo,
		getMainTxHash,
		getFailedTransaction,
		isIncludedAttempt,
		getBlockTimestamp,
		formatBroadcastTime,
		formatBlockTime,
		type OperationStatusKind,
	} from '#lib/view/operation.js';

	interface Props {
		id: string;
		operationStore: Readable<OnchainOperation | undefined>;
	}

	let {id, operationStore}: Props = $props();

	const within = notFoundYetMs(getAppContext().deployments.get().chain);
	let shown = $derived(operationAsShown(operationStore, within));

	// Opening puts the operation id in the URL, so the inspector is addressable
	// and the back gesture closes it (ADR-0004, `work` branch).
	const inspector = getAppContext().overlays.use(pendingOperationOverlay);

	// Map the semantic status kind to an icon component (presentation only).
	const statusIcons: Record<OperationStatusKind, typeof CircleCheckIcon> = {
		pending: ClockIcon,
		notFound: CircleQuestionMarkIcon,
		dropped: TriangleAlertIcon,
		success: CircleCheckIcon,
		failed: CircleXIcon,
		unknown: CircleQuestionMarkIcon,
	};

	// Helper to get block explorer URL
	function getExplorerTxUrl(hash: string): string {
		return route(`/explorer/tx/${hash}`);
	}
</script>

{#if $shown}
	{@const state = $shown.state}
	{@const statusInfo = getOperationStatusInfo(state)}
	{@const StatusIcon = statusIcons[statusInfo.kind]}
	{@const txHash = getMainTxHash($shown)}
	{@const attempts = $shown.attempts}
	{@const firstTx = attempts[0]}
	{@const minedTime = formatBlockTime(getBlockTimestamp(state))}

	<Card.Root>
		<Card.Header class="pb-2">
			<div class="flex items-center justify-between">
				<div class="flex items-center gap-2">
					<StatusIcon class="h-5 w-5" />
					<Card.Title class="text-lg">
						{getOperationName($shown)}
					</Card.Title>
				</div>
				<div class="flex items-center gap-2">
					{#if state?.final}
						<Badge variant="outline">Final</Badge>
					{/if}
					<Badge variant={statusInfo.variant}>
						{statusInfo.label}
					</Badge>
				</div>
			</div>
			{#if firstTx}
				<Card.Description>
					{formatBroadcastTime(firstTx.broadcastTimestampMs)}
				</Card.Description>
			{/if}
		</Card.Header>

		<Card.Content>
			<div class="space-y-3">
				<!-- Transaction Details -->
				{#if attempts.length === 1 && txHash}
					<div class="flex items-center gap-2 text-sm">
						<span class="text-muted-foreground">Transaction:</span>
						<span class="ml-2 font-mono"
							><TransactionHash value={txHash} linkTo="auto" /></span
						>
					</div>
				{:else if attempts.length > 1}
					<div class="text-sm text-muted-foreground">
						{attempts.length} transaction attempts
					</div>
					<div class="space-y-1">
						{#each attempts as tx, i}
							<div class="flex items-center gap-2 text-sm">
								<span class="text-muted-foreground">#{i + 1}:</span>
								<TransactionHash
									value={tx.hash}
									truncate={{start: 6, end: 4}}
									size="sm"
									linkTo="auto"
								/>
								{#if isIncludedAttempt(state, i)}
									<Badge variant="default" class="text-xs">Included</Badge>
									<a
										href={getExplorerTxUrl(tx.hash)}
										class="inline-flex items-center gap-1 text-primary hover:underline"
									>
										<ExternalLinkIcon class="h-4 w-4" />
										View
									</a>
								{/if}
							</div>
						{/each}
					</div>
				{/if}

				<!-- When it was mined, in the chain's own clock. This used to read
				     "Finalized at block {state.final}", where `final` was in fact the
				     inclusion block's unix timestamp: a ten-digit number labelled as a
				     block number. Finality is the badge above; this is the time. -->
				{#if minedTime}
					<div class="text-sm text-muted-foreground">
						Mined {minedTime}
					</div>
				{/if}

				<!-- Operation metadata args -->
				{#if $shown.metadata.type === 'functionCall' && $shown.metadata.args && $shown.metadata.args.length > 0}
					<details class="text-sm">
						<summary
							class="cursor-pointer text-muted-foreground hover:text-foreground"
						>
							Show arguments ({$shown.metadata.args.length})
						</summary>
						<!-- `bigIntReplacer`, because these are DECODED CONTRACT ARGUMENTS:
						     any uint/int parameter arrives here as a bigint, and
						     JSON.stringify throws on one. It threw during RENDER, not on
						     expanding the details, because the <pre> is in the DOM either
						     way - so a single numeric argument anywhere in an operation
						     took the whole transactions page down with
						     "Do not know how to serialize a BigInt". -->
						<pre
							class="mt-2 max-h-40 overflow-auto rounded bg-muted p-2 text-xs">{JSON.stringify(
								$shown.metadata.args,
								bigIntReplacer,
								2,
							)}</pre>
					</details>
				{/if}
			</div>
		</Card.Content>

		<Card.Footer class="flex justify-end gap-2">
			<DebugButton transaction={getFailedTransaction($shown)} size="sm" />
			<Button variant="outline" size="sm" onclick={() => inspector.open(id)}>
				<SearchIcon class="mr-1 h-4 w-4" />
				Inspect
			</Button>
		</Card.Footer>
	</Card.Root>
{/if}
