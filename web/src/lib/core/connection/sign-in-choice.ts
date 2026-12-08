import {get, writable, type Readable} from 'svelte/store';

/**
 * WHETHER A SIGN-IN IS KEPT ON THIS DEVICE ("do not ask again").
 *
 * Kept, @etherplay/connect stores the signed-in account (its signer, its data
 * secret) in local storage and a reload is signed in at once. Not kept, nothing
 * is stored: a reload asks to sign in again, and the account data, encrypted
 * with a key derived from the data secret (see account/local-storage), cannot
 * be read until it does.
 *
 * TWO CHOICES, by kind of sign-in, because asking again costs different
 * things. A hosted sign-in (email, Google, Facebook) asked again is a code by
 * email or a provider's login, so it is kept by default. A wallet asked again
 * is one signature, so by default it is asked.
 *
 * Per device, in local storage; in memory where there is none (the server, a
 * prerender) or where it refuses writes.
 */
export type SignInKind = 'hosted' | 'wallet';

export type SignInChoice = {
	/** Whether a sign-in of each kind is kept on this device. */
	readonly keep: Readable<Readonly<Record<SignInKind, boolean>>>;
	set(kind: SignInKind, keep: boolean): void;
};

const STORAGE_KEY = '__sign_in_keep__';
const DEFAULTS: Record<SignInKind, boolean> = {hosted: true, wallet: false};

export function createSignInChoice(
	storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
): SignInChoice {
	const keep = writable<Record<SignInKind, boolean>>(read(storage));
	return {
		keep: {subscribe: keep.subscribe},
		set(kind, value) {
			keep.update((current) => {
				const next = {...current, [kind]: value};
				try {
					storage?.setItem(STORAGE_KEY, JSON.stringify(next));
				} catch {
					// A storage that refuses writes: the choice holds for this visit.
				}
				return next;
			});
		},
	};
}

function read(
	storage: Pick<Storage, 'getItem'> | undefined,
): Record<SignInKind, boolean> {
	try {
		const parsed: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}');
		const stored =
			parsed && typeof parsed === 'object'
				? (parsed as Partial<Record<SignInKind, unknown>>)
				: {};
		return {
			hosted:
				typeof stored.hosted === 'boolean' ? stored.hosted : DEFAULTS.hosted,
			wallet:
				typeof stored.wallet === 'boolean' ? stored.wallet : DEFAULTS.wallet,
		};
	} catch {
		return {...DEFAULTS};
	}
}

type Options = {doNotStoreLocally?: boolean} & Record<string, unknown>;
type Mechanism = {type: string} & Record<string, unknown>;

/** The parts of a connection the choice reaches. */
export type SignInChoiceConnection = {
	subscribe: Readable<unknown>['subscribe'];
	targetStep: string;
	connect(
		mechanism?: Mechanism,
		options?: Options,
		...rest: unknown[]
	): unknown;
	requestSignature(options?: {doNotStoreLocally?: boolean}): Promise<void>;
	ensureConnected(...args: unknown[]): Promise<unknown>;
};

/**
 * The connection, saying the user's choice on every call that can complete a
 * sign-in: `connect`, `requestSignature` and `ensureConnected`.
 *
 * @etherplay/connect decides whether to store a sign-in from the
 * `doNotStoreLocally` of the call that leads to it, and a call that does not
 * say leaves it to whatever the previous one said (nothing at all after a
 * reload that auto-connected to the last wallet). So every call says it here,
 * once, rather than at each call site, where a sender's bare
 * `ensureConnected()` would quietly turn it back on. A caller's own
 * `doNotStoreLocally` is never overridden (`ensureCanSignAs` sets one).
 *
 * The kind: the call's mechanism, else the one the connection is on, else a
 * wallet (a connect that names nothing opens the picker, and the user's pick
 * connects again, saying its own). A signature is always a wallet's.
 *
 * Everything else is the connection's own: the same store, the same methods.
 * `connectToAddress` among them, which connects through connect's own
 * `connect` (so says "store"): harmless while the app asks for the signature
 * itself, through `requestSignature` above. An app that turns on connect's
 * `requestSignatureAutomaticallyIfPossible` must pass the choice there too.
 */
export function withSignInChoice<C extends SignInChoiceConnection>(
	connection: C,
	choice: SignInChoice,
): C {
	function doNotStore(kind: SignInKind): boolean {
		return !get(choice.keep)[kind];
	}

	function kindOf(mechanism: Mechanism | undefined): SignInKind {
		const type =
			mechanism?.type ??
			(get(connection) as {mechanism?: {type?: string}} | undefined)?.mechanism
				?.type;
		return type === undefined || type === 'wallet' ? 'wallet' : 'hosted';
	}

	function withChoice(options: Options | undefined, kind: SignInKind): Options {
		return options?.doNotStoreLocally !== undefined
			? options
			: {...options, doNotStoreLocally: doNotStore(kind)};
	}

	function isMechanism(value: unknown): value is Mechanism {
		return !!value && typeof value === 'object' && 'type' in value;
	}

	return {
		...connection,
		connect(mechanism?: Mechanism, options?: Options, ...rest: unknown[]) {
			return connection.connect(
				mechanism,
				withChoice(options, kindOf(mechanism)),
				...rest,
			);
		},
		requestSignature(options?: {doNotStoreLocally?: boolean}) {
			return connection.requestSignature(withChoice(options, 'wallet'));
		},
		// The three forms connect reads (`(step?, mechanism?, options?)`,
		// `(mechanism, options?)`, `(options?)`), read the same way and passed on
		// in the first.
		ensureConnected(...args: unknown[]) {
			let step: unknown;
			let mechanism: Mechanism | undefined;
			let options: Options | undefined;
			if (typeof args[0] === 'string') {
				step = args[0];
				if (isMechanism(args[1])) {
					mechanism = args[1];
					options = args[2] as Options | undefined;
				} else {
					options = (args[1] as Options | undefined) ?? (args[2] as Options);
				}
			} else if (isMechanism(args[0])) {
				step = connection.targetStep;
				mechanism = args[0];
				options = args[1] as Options | undefined;
			} else {
				step = connection.targetStep;
				options = args[0] as Options | undefined;
			}
			return connection.ensureConnected(
				step,
				mechanism,
				withChoice(options, kindOf(mechanism)),
			);
		},
	};
}
