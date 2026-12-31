import type {Clock} from '#lib/context/types.js';
import type {TypedDeployments} from '#lib/core/connection/types.js';
import type {Readable} from 'svelte/store';
import {serializer} from '#lib/core/utils/data/serializer.js';
import type {
	BroadcastedTransactionState,
	ExpectedUpdate,
	TransactionIntentEvent,
	TransactionIntentState,
} from '@etherkit/tx-observer';
import type {
	IntendedGasParameters,
	KnownTrackedTransaction,
	PopulatedMetadata,
	TrackedTransaction,
} from '@etherkit/viem-tx-tracker';
import type {TxSource} from '#lib/core/connection/tx-source.js';
import {
	OPERATIONS_SCHEMA_VERSION,
	upgradeStoredOperations,
} from './operations-migration';
import {
	createMultiAccountStore,
	isEncrypted,
	createSyncableStore,
	defineSchema,
	map,
	type DataOf,
	type DeepReadonly,
	type InternalStorage,
	type AccountOrSignerStore,
	type MultiAccountStore,
	type StorageAdapterFactory,
	type StoreWriter,
} from 'synqable';
import {
	withAddedFieldDefaults,
	type AddedFields,
	type AddedFieldsSchema,
} from './added-fields';
import {createAccountDataLifecycle} from './lifecycle';
import {createAccountDataStorage} from './local-storage';
import {createDurableWrite} from './durable-write';
import {
	DEFAULT_SYNC_OPTIONS,
	type AccountDataOwner,
	type AccountDataSync,
} from './sync';
import {PUBLIC_OPERATION_RETENTION_DAYS} from '#lib/kit/env.js';
import {getAddress} from 'viem';

/**
 * Local operations belong to a specific deployment, so the storage key is
 * scoped to the chain + genesis hash + one contract's address. Which contract
 * is app-specific, so the address is passed in rather than hardcoded here
 * (see context/config.ts: operationScopeAddress). The contract should be one
 * whose address is stable for the deployment's lifetime (e.g. the main proxy,
 * not its implementation, which changes on every upgrade).
 */

/** Default number of days to retain completed operations before deletion */
const DEFAULT_OPERATION_RETENTION_DAYS = 7;

/**
 * Parse the retention days from env variable with fallback to default.
 * Returns the retention period in milliseconds.
 */
function getOperationRetentionMs(): number {
	const days = PUBLIC_OPERATION_RETENTION_DAYS
		? parseInt(PUBLIC_OPERATION_RETENTION_DAYS, 10)
		: DEFAULT_OPERATION_RETENTION_DAYS;
	// Fallback to default if parsing fails or value is invalid
	const validDays =
		isNaN(days) || days <= 0 ? DEFAULT_OPERATION_RETENTION_DAYS : days;
	return validDays * 24 * 60 * 60 * 1000;
}

/**
 * WHAT A SENDER MAY SAY OF ITS OPERATION, beside the call the tracker records.
 *
 * Passed as `metadata` to `writeContract`, stored with the operation, so it
 * holds after a reload and in another browser reading the same data.
 */
export type OperationDeclaration = {
	/**
	 * A FAILURE OF THIS MEANS ONLY THAT SOMEBODY ELSE DID IT, so no error toast
	 * is raised for one (`./toastConnector.ts`). For a transaction the APP sends
	 * on its own account, which anybody may send and one is enough (a game
	 * moving its cycle on). Never for one the user asked for: its failure is
	 * then said nowhere but in the list of operations, which still has it.
	 */
	failureIsBenign?: true;
};

export type TransactionMetadata = PopulatedMetadata & OperationDeclaration;

/**
 * WHAT WAS ASKED, once. Identical across attempts by construction: a
 * replacement re-sends the same call at a higher price, so nothing here can
 * differ between tries, and storing it per attempt would invite the two copies
 * to disagree.
 *
 * `from` and `source` are hoisted for the same reason the replacement path
 * exists: replacing reuses the nonce, nonces are per-account, so ONE route owns
 * the slot for the whole operation. If a per-attempt route ever becomes real
 * they move down into {@link OperationAttempt} and only the projection changes.
 *
 * `source` is what makes "which route signed this" survive a reload. It is
 * declared as present because everything sent from now on carries one; records
 * written before it existed do not, which is what `isKnownSource` is for.
 */
export type OperationCall = {
	from: `0x${string}`;
	to: `0x${string}` | null;
	value: bigint;
	data: `0x${string}`;
	chainId?: number;
	source: TxSource;
};

/**
 * ONE BROADCAST. Only the parts that differ between tries.
 *
 * `nonce` STAYS HERE rather than being hoisted beside `from`. Hoisting it would
 * encode "one operation is one nonce slot", which is true of replacement and
 * not of the observer's model: a dropped transaction re-sent at a fresh nonce
 * is still the same intent, and a record shaped to forbid that would have to be
 * migrated again the day detection lands.
 *
 * `gasParameters` is the TRACKER'S OWN TYPE, deliberately the all-optional
 * `IntendedGasParameters` rather than the txType-discriminated union: it is the
 * one arm every other arm is assignable to, so a stored attempt can be read for
 * a fee without a cast and without switching on `txType` at every call site
 * (see `deriveMinGasPrice`).
 *
 * `state` is OBSERVER-OWNED and matched by hash. The app never writes it.
 */
export type OperationAttempt = {
	hash: `0x${string}`;
	nonce: number;
	broadcastTimestampMs: number;
	gasParameters: IntendedGasParameters;
	txType?: string;
	state?: BroadcastedTransactionState;
};

/**
 * ONE FACT, ONE OWNER, ONE HOME.
 *
 * - `metadata` is app-owned and written once at creation: what the transaction
 *   MEANS, the tracker's metadata verbatim and nothing else. Plumbing does not
 *   travel in it, which is why there is no `operationId` here: a replacement
 *   names its operation through the tracker's `correlation`, which is carried
 *   on the event and deliberately never stored.
 * - `call` and `attempts` are app-owned: what was asked, and each time it was
 *   sent.
 * - `state` and `attempts[].state` are OBSERVER-OWNED.
 *
 * There is no stored `transactionIntent`. The observer's view of an operation
 * is a PROJECTION of the fields above (see `toTransactionIntent`), built where
 * the observer is fed. Storing it as well is what let the same transaction
 * exist twice, in two shapes, and let an observer update overwrite dispatch
 * facts the observer never had.
 */
export type OnchainOperation = {
	metadata: TransactionMetadata;
	/**
	 * What would prove this happened even if none of our transactions did it.
	 * Carried and persisted, never invented: detection is not wired up, and a
	 * field the app fabricates is worse than one it does not have.
	 */
	expectedUpdate?: ExpectedUpdate;
	call: OperationCall;
	attempts: OperationAttempt[];
	state?: TransactionIntentState;
};

const schema = defineSchema({
	operations: map<OnchainOperation>(),
});

export type Schema = typeof schema;

/**
 * The whole account data's schema: the framework's `operations` and the
 * fields an app adds (see {@link AddedFields}).
 */
export type AccountDataSchema<F extends AddedFieldsSchema = {}> = Schema & F;

export type {AddedFields, AddedFieldsSchema};

/**
 * Everything in an operations key EXCEPT which account's list it is.
 *
 * Where one account's operations are stored, minus the account. Written ONCE
 * and shared by both users (the live store's key, and the scan in
 * {@link readAllStoredOperations}), because two copies of a storage key formula
 * is two chances to read from a slightly different place than you wrote to.
 *
 * Being able to name the scope WITHOUT naming an account is what lets the scan
 * find every list this browser holds without knowing whose they are. That in
 * turn is why nothing here has to guess at address CASING any more: the account
 * is read out of the key rather than built into it, so there is no spelling to
 * get wrong. The scope's own casing cannot drift, since the writer and the
 * reader are handed the same `operationScopeAddress(deployments)` value.
 */
function operationsStorageKeyPrefix(params: {
	chainId: number;
	genesisHash: string;
	scopeAddress: `0x${string}`;
}): string {
	const {chainId, genesisHash, scopeAddress} = params;
	return `__private__${chainId}_${genesisHash}_${scopeAddress}_`;
}

function operationsStorageKey(params: {
	chainId: number;
	genesisHash: string;
	scopeAddress: `0x${string}`;
	account: string;
}): string {
	const {account, ...scope} = params;
	return `${operationsStorageKeyPrefix(scope)}${account}`;
}

/**
 * Parse one stored operations envelope. `undefined` means NOT KNOWN.
 *
 * THE SHAPE IS SYNQABLE'S, AND IT IS NOT A PUBLIC CONTRACT. `{$version, data:
 * {operations}}` is what `createSyncableStore` writes today, read back here
 * without going through it. If that ever changes this must degrade to "I do not
 * know" and never to "there are none", because the second is the app inventing
 * evidence that it never saw a transaction, which is the failure this whole
 * feature exists to prevent. Hence the explicit check below rather than a
 * `?? {}`. `test/lib/account/stored-operations.svelte.test.ts` writes through
 * the real store and reads back through here, so drift fails loudly, not
 * quietly.
 *
 * IT ALSO OWES THE STORE'S MIGRATIONS. Bypassing the store means bypassing what
 * the store does on load, and a record written by an older build is not the
 * shape the callers expect. The same upgrade function runs here; see the note
 * at the return, and `operations-migration.ts` for why there is only one.
 */
function parseStoredOperations(
	raw: string | null,
): Record<string, OnchainOperation> | undefined {
	if (!raw) return undefined;
	try {
		const stored = serializer.deserialize(raw) as
			| {$version?: number; data?: {operations?: Record<string, unknown>}}
			| undefined;
		const operations = stored?.data?.operations;
		if (!operations || typeof operations !== 'object') return undefined;

		// THE SECOND READ PATH, AND IT NEEDS THE SAME MIGRATION. This bypasses the
		// store entirely, so without this it would keep handing out pre-migration
		// records that the rest of the app no longer understands - and the caller
		// is reconciliation, which would then read no nonces off them and tell the
		// user a transaction may have been sent while it sits in their list.
		//
		// Version-gated, not unconditional: the migration is cheap but re-running
		// it on every scan of an already-current store is work for nothing.
		if ((stored?.$version ?? 0) < OPERATIONS_SCHEMA_VERSION) {
			return upgradeStoredOperations(stored).data.operations;
		}
		return operations as Record<string, OnchainOperation>;
	} catch {
		return undefined;
	}
}

/**
 * Every stored operations list on this chain and deployment, whoever's it is.
 *
 * WHY WHOSE LIST IT IS DOES NOT MATTER. The one question this serves is "has
 * this app already recorded a transaction from sender S at nonce N", and that
 * pair names ONE transaction slot on a chain: a nonce belongs to the account
 * that signs, not to the player whose list happens to hold the record. So the
 * scope an operation was filed under carries no information for this question,
 * and searching every scope is the accurate way to ask it rather than a
 * scattergun.
 *
 * Reading one scope was accurate only while the sender and the list-owner were
 * the same address, which stopped being true when a second sender arrived. A
 * signer's transactions are filed under the PLAYER, and so are a payer's, so
 * looking them up under their own address found an empty scope that is never
 * written and reported NOT KNOWN for a transaction sitting in the user's list.
 *
 * `complete` is false when anything could not be read (no storage at all, or an
 * envelope that would not parse). A caller may trust a HIT either way, since
 * finding the transaction is definite; only a MISS needs completeness, because
 * the thing we failed to read is exactly where the answer might have been.
 *
 * `encrypted` lists the accounts whose list is encrypted (./local-storage): it
 * cannot be read here, without their sign-in, and is not read as incomplete
 * either, since it can be once they sign in. The caller decides (the live store
 * of a signed-in account is its content; any other waits for its sign-in).
 */
export function readAllStoredOperations(params: {
	deployments: TypedDeployments;
	scopeAddress: `0x${string}`;
}): {
	operations: Record<string, OnchainOperation>[];
	complete: boolean;
	encrypted: string[];
} {
	const {deployments, scopeAddress} = params;
	if (typeof localStorage === 'undefined') {
		return {operations: [], complete: false, encrypted: []};
	}

	const prefix = operationsStorageKeyPrefix({
		chainId: deployments.chain.id,
		genesisHash: deployments.chain.genesisHash,
		scopeAddress,
	});

	const operations: Record<string, OnchainOperation>[] = [];
	const encrypted: string[] = [];
	let complete = true;
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (!key || !key.startsWith(prefix)) continue;
			const raw = localStorage.getItem(key);
			if (raw && isEncrypted(raw)) {
				encrypted.push(key.slice(prefix.length));
				continue;
			}
			const parsed = parseStoredOperations(raw);
			// An envelope under our own prefix that we cannot read is the one case
			// that must not be silently skipped: it may be the list holding the
			// transaction being asked about.
			if (parsed === undefined) complete = false;
			else operations.push(parsed);
		}
	} catch {
		// Enumeration itself failed (a storage that throws on access). Whatever was
		// gathered still counts, but a miss can no longer be trusted.
		complete = false;
	}

	return {operations, complete, encrypted};
}

export function createAccountData<F extends AddedFieldsSchema = {}>(params: {
	/**
	 * The account the data is of: its address, or `{owner, privateKey}` for a
	 * signed-in account whose data syncs, the key being its data secret (see
	 * `accountDataOwner` in ./sync).
	 */
	accountStore: Readable<AccountDataOwner>;
	deployments: TypedDeployments;
	clock: Clock;
	/** Address of the contract that scopes local operation data. */
	scopeAddress: `0x${string}`;
	/**
	 * Where an account's data is persisted. `localStorage` when omitted, which
	 * is what the app uses, encrypted with a key from the account's data secret
	 * when `dataSecretOf` gives one (./local-storage); a test supplies an
	 * adapter it controls (one whose load or save fails).
	 */
	storageAdapter?: StorageAdapterFactory<InternalStorage<AccountDataSchema<F>>>;
	/**
	 * The data secret of a signed-in account, read when its store is built:
	 * its local storage is then encrypted. Omitted, or `undefined` for an
	 * account, it is stored in the clear.
	 */
	dataSecretOf?: (account: `0x${string}`) => `0x${string}` | undefined;
	/**
	 * The account whose data waits for its sign-in (./sync, `awaitingSignIn`):
	 * the lifecycle then says `loading`, `awaiting: 'sign-in'`, rather than that
	 * no account is connected.
	 */
	awaitingSignIn?: Readable<`0x${string}` | undefined>;
	/**
	 * Fields the app adds to its account data, beside `operations`, typed
	 * through synqable's `defineSchema`: the app then reads and writes them
	 * through the same handle (`writer()`, `ready()`, `writeDurably`) and reads
	 * them through `watchField`, with no cast. Stored with the operations, so
	 * they are synced (encrypted on the service) wherever the account data is.
	 */
	fields?: AddedFields<F>;
	/**
	 * A sync service, handed in by the composition root (./sync). An account
	 * syncs through it only when the account store carries its data secret;
	 * one known by its address alone stays local, as does every account when
	 * this is omitted.
	 */
	sync?: AccountDataSync;
	/**
	 * How to open the data of an account that is NOT the connected one, to file
	 * a transaction it sent ({@link fileBroadcastFor}): the arguments its store
	 * is built with, or `undefined` when it cannot be opened from here (its data
	 * is encrypted with a key this session does not hold). `privateKey` is
	 * handed to its store as the connected account's would be (the data secret,
	 * which also syncs it). The address alone when omitted: the store is then
	 * built like the connected account's, its local storage encrypted with
	 * `dataSecretOf(account)` when this session has it. Without it, a record
	 * stored encrypted does not load (`AccountDataLockedError`, ./local-storage),
	 * so the filing fails and the in-flight ledger keeps the hash, rather than
	 * anything being written over the record.
	 */
	detachedOwner?: (
		account: `0x${string}`,
	) => {account: `0x${string}`; privateKey?: `0x${string}`} | undefined;
}) {
	const {accountStore, deployments, clock, scopeAddress, fields, sync} = params;
	const detachedOwner =
		params.detachedOwner ??
		((account: `0x${string}`) => ({account, privateKey: undefined}));
	type S = AccountDataSchema<F>;

	const fullSchema = defineSchema({
		...fields?.schema,
		...schema,
	}) as S;
	const defaultData = () =>
		({...fields?.defaults(), operations: {}}) as DataOf<S>;

	/** Per account, since the key of its local storage is its own. */
	function storageAdapterFor(
		account: `0x${string}`,
	): StorageAdapterFactory<InternalStorage<S>> {
		const base: StorageAdapterFactory<InternalStorage<S>> =
			params.storageAdapter ??
			(() =>
				createAccountDataStorage<InternalStorage<S>>({
					serializer,
					secret: params.dataSecretOf?.(account),
				}));
		return fields ? withAddedFieldDefaults(base, fields.defaults) : base;
	}

	let lastId: number = 0;
	/** Increasing, from the clock: never the same id twice from this store. */
	function generateId() {
		const id = Math.max(clock.now(), lastId + 1);
		lastId = id;
		return id.toString();
	}

	// Built once: the factory a sync service hands for this deployment.
	const syncAdapterFactory = sync?.adapterFactory<S>({
		chainId: deployments.chain.id,
		genesisHash: deployments.chain.genesisHash,
		scopeAddress,
	});

	const storeFor = (account: `0x${string}`, privateKey?: `0x${string}`) =>
		createSyncableStore<S>({
			schema: fullSchema,
			account,
			// The data secret when the account syncs, for the service. The
			// storage adapter is handed it too and ignores it: its key comes
			// from `dataSecretOf`, synced or not (see ./sync).
			privateKey,
			sync:
				privateKey && syncAdapterFactory
					? {
							adapterFactory: syncAdapterFactory,
							options: {...DEFAULT_SYNC_OPTIONS, ...sync?.options},
						}
					: undefined,
			defaultData,
			// ONE UPGRADE FUNCTION, TWO READ PATHS. This is the store's; the
			// same function is applied in `readStoredOperations`, which parses
			// localStorage itself and never comes through here.
			schemaVersion: OPERATIONS_SCHEMA_VERSION,
			migrations: {
				// It upgrades `operations` and carries every other field of the
				// envelope through untouched, so it is the whole schema's too.
				[OPERATIONS_SCHEMA_VERSION]: upgradeStoredOperations as (
					oldData: unknown,
				) => InternalStorage<S>,
			},
			clock: () => clock.now(),
			storage: {
				adapterFactory: storageAdapterFor(account),
				key: operationsStorageKey({
					chainId: deployments.chain.id,
					genesisHash: deployments.chain.genesisHash,
					scopeAddress,
					account,
				}),
			},
		});

	const store = createMultiAccountStore<S>({
		// synqable takes either kind of account from the one store; its type
		// says so as a union of two stores rather than a store of a union.
		accountStore: accountStore as AccountOrSignerStore,
		schema: fullSchema,
		factory: (account, privateKey) => storeFor(account, privateKey),
	});

	/**
	 * The same store, seen through the framework's own schema, for the
	 * framework's own writes. Sound because `operations` is one field whatever
	 * an app adds beside it (`AddedFieldsSchema` forbids redefining it); needed
	 * because inside this generic function the compiler cannot resolve
	 * `operations`' item type through an unknown `F`.
	 */
	const operationsStore = store as unknown as MultiAccountStore<Schema>;

	/**
	 * The current account's write handle, OBTAINED AT EACH WRITE.
	 *
	 * A handle belongs to the store of the account it was obtained for and is
	 * revoked when that store stops (an account switch, a disconnect), after
	 * which every method throws. So nothing here keeps one: each write asks for
	 * the current one, and `undefined` (no account, or its data not loaded yet)
	 * is handled at the site, which is where the right answer is known.
	 */
	function currentWriter(): StoreWriter<Schema> | undefined {
		return operationsStore.writer();
	}

	function findOperationByTxHash(
		operations: DeepReadonly<DataOf<Schema>>['operations'],
		txHash: string,
	) {
		for (const operationID of Object.keys(operations)) {
			const txIndex = operations[operationID].attempts.findIndex(
				(attempt) => attempt.hash === txHash,
			);
			if (txIndex >= 0) {
				return {operationID, txIndex};
			}
		}
	}

	/** The dispatch facts of one broadcast, as an attempt. */
	function attemptOf(
		transaction: TrackedTransaction<TransactionMetadata, TxSource>,
	): OperationAttempt {
		return {
			hash: transaction.hash,
			nonce: transaction.nonce,
			broadcastTimestampMs: transaction.broadcastTimestampMs,
			gasParameters: transaction.gasParameters,
			...(transaction.txType !== undefined ? {txType: transaction.txType} : {}),
		};
	}

	/** What was asked, from the same broadcast. */
	function callOf(
		transaction: TrackedTransaction<TransactionMetadata, TxSource>,
	): OperationCall {
		return {
			from: transaction.from,
			to: transaction.to,
			value: transaction.value,
			data: transaction.data,
			...(transaction.chainId !== undefined
				? {chainId: transaction.chainId}
				: {}),
			source: transaction.source,
		};
	}

	function addOperationFromTrackedTransaction(
		transaction: TrackedTransaction<TransactionMetadata, TxSource>,
	) {
		const writer = currentWriter();
		if (writer) {
			const id = generateId();
			writer.addItem(
				'operations',
				id,
				{
					// The tracker's metadata VERBATIM, and nothing else beside it.
					metadata: transaction.metadata,
					call: callOf(transaction),
					attempts: [attemptOf(transaction)],
				},
				{deleteAt: clock.now() + getOperationRetentionMs()},
			);
		} else {
			throw new Error(`accountData not ready`);
		}
	}

	/** An operation with the final values of one of its attempts folded in. */
	function knownPatch(
		operation: OnchainOperation,
		txIndex: number,
		transaction: KnownTrackedTransaction<TransactionMetadata, TxSource>,
	): OnchainOperation {
		return {
			...operation,
			call: {...operation.call, ...callOf(transaction)},
			attempts: operation.attempts.map((attempt, i) =>
				i === txIndex
					? {
							...attempt,
							...attemptOf(transaction),
							// Observer-owned, and the fetch has no opinion on it.
							state: attempt.state,
						}
					: attempt,
			),
		};
	}

	/**
	 * Fold in the transaction's FINAL values, once the tracker has them.
	 *
	 * "Known", not "fetched", matching `transaction:known` and the `known: true`
	 * discriminant on the payload: it names the promise (these values are final
	 * rather than intended) instead of the mechanism, which is not uniform. An
	 * ordinary send reads them back from the chain; a raw send parses them from
	 * the signed payload and fetches nothing.
	 *
	 * It is NOT a mined signal. It fires while the transaction is still in the
	 * mempool, so nothing here may treat it as inclusion; inclusion is the
	 * observer's to report, through `state`.
	 */
	function updateOperationFromKnownTransaction(
		transaction: KnownTrackedTransaction<TransactionMetadata, TxSource>,
	) {
		const writer = currentWriter();
		if (writer) {
			const txFound = findOperationByTxHash(
				writer.read().operations,
				transaction.hash,
			);
			if (!txFound) {
				console.error(`no operations found with tx: ${transaction.hash}`);
				return;
			}

			// The chain's own values for the attempt that was fetched, and for the
			// call it made. PER FIELD, not by replacing the record: the fetched
			// transaction is one attempt, and it knows nothing about the others or
			// about the observer state already sitting on them.
			writer.patchItem('operations', txFound.operationID, (operation) =>
				knownPatch(operation, txFound.txIndex, transaction),
			);
		} else {
			throw new Error(`accountData not ready`);
		}
	}

	function updateOperationFromTransactionStateUpdated(
		event: TransactionIntentEvent,
	) {
		const operationID = event.id;
		// NO HANDLE, NOTHING TO WRITE, AND NOTHING LOST. The observer is fed from
		// this store (see `hookTxObserverToAccountData`), so an update arriving while
		// there is no loaded store belongs to an account that went away, or comes
		// before the new account's data has loaded, which re-feeds the observer once
		// it has (`onInitialData`) and so re-emits the state. This was silent with
		// no account before; a store still loading used to throw synqable's "Store
		// is not ready" into the observer's emit, which helped nobody.
		const accountData = currentWriter();
		if (accountData) {
			// tx-observer is built in a way that we can be sure that the tx belong to the current account
			if (
				event.intent.state?.outcome === 'Success' &&
				event.intent.state.final
			) {
				// on Success we delete when inclusion is final
				accountData.removeItem('operations', operationID);
			} else {
				// THE OBSERVER OWNS STATE AND ONLY STATE.
				//
				// This used to rebuild `transactions` as the observer's array plus
				// whatever local entries it did not have, which meant a state update
				// REPLACED the stored transactions wholesale. Everything the observer
				// was never told about went with them: gas parameters, the source
				// route, the calldata. The merge existed to defend against the
				// observer holding a transaction the store did not, which cannot
				// happen: the observer is FED FROM THE STORE (see
				// `hookTxObserverToAccountData`), so its transactions are always a
				// subset of ours.
				//
				// So: the app owns `attempts`, and this patches ONLY the per-hash
				// state and the intent state. A hash we do not have is ignored rather
				// than adopted, because adopting it would be inventing an attempt.
				accountData.patchItem('operations', operationID, (operation) => {
					const stateByHash = new Map(
						event.intent.transactions.map((tx) => [tx.hash, tx.state]),
					);

					return {
						...operation,
						attempts: operation.attempts.map((attempt) =>
							stateByHash.has(attempt.hash)
								? {...attempt, state: stateByHash.get(attempt.hash)}
								: attempt,
						),
						state: event.intent.state,
					};
				});
			}
		}
	}

	/**
	 * Add a new broadcast to an existing operation (used for resubmit).
	 *
	 * Appends an ATTEMPT and touches nothing else: the call is identical by
	 * construction (a replacement re-sends the same bytes at a higher price) and
	 * the metadata still says what the operation means. The observer state is
	 * left alone; the observer recomputes it from the new attempt list.
	 *
	 * RETURNS WHETHER IT ATTACHED, rather than swallowing a miss. The named
	 * operation can genuinely be gone by the time a broadcast arrives, because a
	 * successful finalization deletes it, and the caller's remedy is to file the
	 * transaction as a new operation instead. Reporting nothing left the caller
	 * unable to tell that apart from success, so a replacement whose operation
	 * had just finalized was recorded NOWHERE while being on chain.
	 */
	function addTransactionToOperation(
		operationId: string,
		transaction: TrackedTransaction<TransactionMetadata, TxSource>,
	): boolean {
		// ONE CHECK for both the read and the write: the handle that says the
		// operation is there is the one that patches it.
		const writer = currentWriter();
		if (!writer) {
			throw new Error(`accountData not ready`);
		}
		if (!writer.read().operations[operationId]) {
			return false;
		}
		writer.patchItem('operations', operationId, (op) => ({
			...op,
			attempts: [...op.attempts, attemptOf(transaction)],
		}));
		return true;
	}

	/**
	 * The spelling of `account` its data is stored under, when there is data:
	 * the key embeds whatever spelling the account store handed in, which is
	 * normally the provider's lowercase form, while a transaction may carry a
	 * checksummed one (the same reason {@link readStoredOperations} looks under
	 * every spelling). As given when nothing is stored yet.
	 */
	function storedSpelling(account: `0x${string}`): `0x${string}` {
		if (typeof localStorage === 'undefined') return account;
		const spellings = new Set<`0x${string}`>([
			account,
			account.toLowerCase() as `0x${string}`,
		]);
		try {
			spellings.add(getAddress(account));
		} catch {
			// Not a checksummable address; the other spellings still apply.
		}
		for (const spelling of spellings) {
			const key = operationsStorageKey({
				chainId: deployments.chain.id,
				genesisHash: deployments.chain.genesisHash,
				scopeAddress,
				account: spelling,
			});
			if (localStorage.getItem(key) !== null) return spelling;
		}
		return account;
	}

	/** Whether two spellings name the same address. */
	function sameAccount(a: string, b: string): boolean {
		return a.toLowerCase() === b.toLowerCase();
	}

	/**
	 * Whether a transaction from `account` can be filed right now, on this call
	 * stack, into the data that is open: the connected account's, loaded.
	 *
	 * False for every other case, and each of them has an answer: the data of
	 * the account that SENT it is opened for it ({@link fileBroadcastFor}).
	 */
	function canWriteFor(account: `0x${string}`): boolean {
		const writer = currentWriter();
		return writer !== undefined && sameAccount(writer.account, account);
	}

	/** Attach a replacement to its operation, or file the transaction as one. */
	function fileInto(
		writer: StoreWriter<Schema>,
		transaction: TrackedTransaction<TransactionMetadata, TxSource>,
		correlation: string | undefined,
		immediate: boolean,
	) {
		if (correlation !== undefined && writer.read().operations[correlation]) {
			writer.patchItem(
				'operations',
				correlation,
				(op) => ({...op, attempts: [...op.attempts, attemptOf(transaction)]}),
				{immediate},
			);
			return;
		}
		// An id this data does not hold yet: ids are made from the clock by THIS
		// store, and data written by another session (an account's own data,
		// opened for the occasion) may already hold the same one.
		let id = generateId();
		while (writer.read().operations[id]) id = generateId();
		writer.addItem(
			'operations',
			id,
			{
				metadata: transaction.metadata,
				call: callOf(transaction),
				attempts: [attemptOf(transaction)],
			},
			{deleteAt: clock.now() + getOperationRetentionMs(), immediate},
		);
	}

	/**
	 * Write into the data of `account`, wherever it is: the connected account's
	 * once it has loaded, or the account's own data opened for the occasion
	 * when another account, or none, is connected. Resolves once the write is
	 * on storage; rejects when the data cannot be opened or written.
	 *
	 * THE ACCOUNT'S OWN DATA, OPENED AND CLOSED AGAIN. The same store the app
	 * builds for an account it connects (same key, same migrations), loaded,
	 * written with `immediate`, and stopped once `persisted()` says the write is
	 * on storage. When that account connects later, its data is restored from
	 * there like any other. What it cannot see is a store for the same account
	 * opened elsewhere at the same instant (another tab, or this account
	 * connecting during the few milliseconds the write takes); the same limit
	 * {@link readStoredOperations} documents for reading.
	 */
	/** Writes into accounts' own data, chained per account (lowercase). */
	const detachedWrites = new Map<string, Promise<void>>();

	function writeFor(
		account: `0x${string}`,
		write: (writer: StoreWriter<Schema>, immediate: boolean) => void,
	): Promise<void> {
		// ONE AT A TIME PER ACCOUNT. Two broadcasts answered together (a Cancel
		// with two transactions in the wallet) would otherwise open two stores
		// of the same record, and the last save would drop the first write.
		const key = account.toLowerCase();
		const previous = detachedWrites.get(key) ?? Promise.resolve();
		const next = previous.catch(() => {}).then(() => writeNow(account, write));
		const settled = next.catch(() => {});
		detachedWrites.set(key, settled);
		void settled.then(() => {
			if (detachedWrites.get(key) === settled) detachedWrites.delete(key);
		});
		return next;
	}

	async function writeNow(
		account: `0x${string}`,
		write: (writer: StoreWriter<Schema>, immediate: boolean) => void,
	): Promise<void> {
		// Its data is the open one, still loading: wait for it, and write only if
		// it is still the open one then. A rebuild of the same account's store
		// (synqable rebuilds it when its key changes) rejects `ready()` while a
		// new store for it is loading, which is then the one to wait for, never
		// a second store of its own: bounded, so a store that keeps changing
		// still gets an answer.
		for (let attempt = 0; attempt < 3; attempt++) {
			const live = operationsStore.get();
			if (!live || !sameAccount(live.account, account)) break;
			const writer = await operationsStore.ready().catch(() => undefined);
			if (
				writer &&
				operationsStore.get()?.writer() === writer &&
				sameAccount(writer.account, account)
			) {
				write(writer, false);
				await writer.persisted();
				return;
			}
		}
		const live = operationsStore.get();
		if (live && sameAccount(live.account, account)) {
			throw new Error(`the data of ${account} kept changing while it loaded`);
		}
		const owner = detachedOwner(account);
		if (!owner) {
			throw new Error(
				`the data of ${account} cannot be opened while it is not connected`,
			);
		}
		const detached = storeFor(
			storedSpelling(owner.account),
			owner.privateKey,
		) as unknown as ReturnType<typeof createSyncableStore<Schema>>;
		try {
			await detached.load();
			const writer = await detached.ready();
			write(writer, true);
			await writer.persisted();
		} finally {
			detached.stop();
		}
	}

	/**
	 * File a broadcast into the data of the account that SENT it (`owner`, its
	 * `from` unless a local signer sent it for that account), when that is not
	 * the data open right now ({@link canWriteFor} is false): another account is
	 * connected, none is, or the owner's data is still loading.
	 *
	 * WHY. A transaction belongs to its sender, and the wallet may send it long
	 * after the user moved on: they cancelled the connection while it waited in
	 * the wallet, switched account, or reloaded. Filing it only into the
	 * connected account's data lost it from the list in all of those cases (it
	 * went to the in-flight ledger, which keeps its hash but cannot track it),
	 * and filed it into the WRONG account's list when another was connected.
	 */
	function fileBroadcastFor(
		transaction: TrackedTransaction<TransactionMetadata, TxSource>,
		correlation: string | undefined,
		owner: `0x${string}` = transaction.from,
	): Promise<void> {
		return writeFor(owner, (writer, immediate) =>
			fileInto(writer, transaction, correlation, immediate),
		);
	}

	/**
	 * {@link updateOperationFromKnownTransaction}, for a transaction whose
	 * sender's data is not the one open right now. A transaction the sender's
	 * data does not hold is left alone, as there.
	 */
	function updateKnownFor(
		transaction: KnownTrackedTransaction<TransactionMetadata, TxSource>,
		owner: `0x${string}` = transaction.from,
	): Promise<void> {
		return writeFor(owner, (writer, immediate) => {
			const found = findOperationByTxHash(
				writer.read().operations,
				transaction.hash,
			);
			if (!found) return;
			writer.patchItem(
				'operations',
				found.operationID,
				(operation) => knownPatch(operation, found.txIndex, transaction),
				{immediate},
			);
		});
	}

	/**
	 * Whether this account's data has been restored and can be read.
	 *
	 * Storage is asynchronous and per-account, so "the item is not there" and
	 * "we do not know yet" are different answers, and a caller that cannot tell
	 * them apart will report a missing thing that is merely late. Exposed here so
	 * callers ask the store rather than walking `get()?.get()?.status` into its
	 * internals.
	 */
	function isReady(): boolean {
		return store.writer() !== undefined;
	}

	/**
	 * The current account's data if it has loaded, `undefined` otherwise (no
	 * account, loading, failed). For a reader that does not write: the same
	 * question as `isReady()`, answered with the data, so a caller does not walk
	 * `get()?.get()` into the store or take a write handle only to read.
	 */
	function read():
		ReturnType<StoreWriter<AccountDataSchema<F>>['read']> | undefined {
		const current = store.get()?.get();
		return current?.status === 'ready' ? current.data : undefined;
	}

	/**
	 * The current account's data lifecycle as ONE readable: `no-account`,
	 * `loading`, `ready`, or `error` with the load's error. What a consumer that
	 * must not act on data it has not got (the submission, the HUD) derives
	 * from; see {@link createAccountDataLifecycle}.
	 */
	const lifecycle$ = createAccountDataLifecycle(store, params.awaitingSignIn);

	/**
	 * Write through the current account's handle and resolve only once the data
	 * is ON STORAGE; for a writer that must not act before then (the
	 * commit-reveal submission storing a secret before its commit is sent). See
	 * {@link createDurableWrite} for what it waits for and how it rejects.
	 */
	const writeDurably = createDurableWrite(store);

	return {
		...store,
		lifecycle$,
		writeDurably,
		isReady,
		read,
		addOperationFromTrackedTransaction,
		addTransactionToOperation,
		updateOperationFromKnownTransaction,
		updateOperationFromTransactionStateUpdated,
		canWriteFor,
		fileBroadcastFor,
		updateKnownFor,
	};
}

/** The account data of an app that adds the fields `F`. */
export type AccountDataStore<F extends AddedFieldsSchema = {}> = ReturnType<
	typeof createAccountData<F>
>;

/**
 * The account data as the framework sees it: `operations` only. An app's
 * {@link AccountDataStore} with added fields is assignable to it, so anything
 * the framework hands the account data to takes either.
 */
export type MultiAccountDataStore = AccountDataStore;
