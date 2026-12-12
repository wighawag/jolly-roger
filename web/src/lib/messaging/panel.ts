/**
 * THE MESSAGING PANEL'S STATE, so its components only render it: which view is
 * open (the room, the direct messages, one conversation), the inbox derived from
 * missiv's conversation list, the conversation being shown with the right
 * reading mode, and the actions with their failures.
 *
 * Shared by the shell's panel and any page that opens a conversation (the demo:
 * a greeting's author), hence a store rather than a component's own state.
 */
import {derived, get, readable, writable, type Readable} from 'svelte/store';
import type {
	ChatMessage,
	ConversationList,
	CurrentConversation,
	Room as RoomState,
} from '@missiv/client';
import type {MessagingServices} from './messaging';
import {
	isUnread,
	memberOf,
	membersOfConversationID,
	readMissivPushHandoff,
	sameMember,
	type Member,
	type MissivPushData,
} from '@missiv/common';

export type PanelView =
	| {kind: 'room'}
	| {kind: 'direct'}
	| {kind: 'conversation'; address: `0x${string}`};

export type PanelState = {
	open: boolean;
	view: PanelView;
	/** the last action that failed (accept, reject), until dismissed */
	error?: string;
};

/** A direct conversation as the inbox lists it: the other member, and where it stands. */
export type InboxItem = {
	address: `0x${string}`;
	/** false for a request: someone wrote first, not answered yet */
	accepted: boolean;
	/** accepted, with a message newer than the last read */
	unread: boolean;
	/** the server time of its newest message (ms) */
	lastMessage: number;
};

export type Inbox =
	| {step: 'Idle' | 'Fetching'}
	| {
			step: 'Fetched';
			/** the conversations and requests, newest first; a rejected one is not listed */
			items: InboxItem[];
			/** the other members of the conversations this account rejected (blocked) */
			rejected: `0x${string}`[];
			/** what the panel's badge counts: unread conversations and requests */
			count: number;
	  };

/** The conversation the panel shows, read with the mode its acceptance calls for. */
export type ConversationView = {
	address: `0x${string}`;
	/** false while it is a request: shown without answering, with accept and reject */
	accepted: boolean;
	conversation: CurrentConversation;
};

export type MessagingPanel = Readable<PanelState> & {
	/** undefined when messaging is not configured */
	inbox: Readable<Inbox> | undefined;
	/** the room as shown, its lines kept while joining (`keepRoomLines`, DF13); undefined when not configured */
	room: Readable<RoomState> | undefined;
	/** undefined unless a conversation is open AND the inbox has answered (shown loading) */
	conversationView: Readable<ConversationView | undefined>;
	toggle(): void;
	close(): void;
	show(view: PanelView): void;
	/** open the panel on a direct conversation with `address` */
	openConversation(address: `0x${string}`): void;
	accept(address: `0x${string}`): Promise<void>;
	/** blocks the sender here, and goes back to the inbox */
	reject(address: `0x${string}`): Promise<void>;
	dismissError(): void;
};

const lower = (address: string) => address.toLowerCase() as `0x${string}`;

/** The inbox of a conversation list: the other member of each conversation, newest first. */
export function inboxOf(list: ConversationList): Inbox {
	if (list.step !== 'Fetched') {
		return {step: list.step};
	}
	const me = lower(list.address);
	// a member is an account and a handle (missiv 0.10, ADR-0008); this app has
	// no handles, so the other member is the other account
	const otherOf = (members: Member[]) =>
		lower(
			members.find((member) => lower(member.account) !== me)?.account ?? me,
		);
	const items = list.conversations
		.filter((conversation) => conversation.status !== 'rejected')
		.map((conversation) => {
			const accepted = conversation.status === 'accepted';
			return {
				address: otherOf(conversation.members),
				accepted,
				unread: accepted && isUnread(conversation),
				lastMessage: conversation.lastMessageAt,
			};
		})
		.sort((a, b) => b.lastMessage - a.lastMessage);
	const rejected = list.conversations
		.filter((conversation) => conversation.status === 'rejected')
		.map((conversation) => otherOf(conversation.members));
	return {
		step: 'Fetched',
		items,
		rejected,
		count: list.numUnread + list.numUnaccepted,
	};
}

/**
 * A room line's text (missiv 0.11, ADR-0009): each room message is signed and
 * checked on its own, so it carries its `content`, or, when the check failed,
 * an `error` saying why, shown in its place and marked.
 */
export function roomLine(message: Pick<ChatMessage, 'content' | 'error'>): {
	text: string;
	unverified: boolean;
} {
	if (message.error) {
		return {
			text: `Unverified message (${message.error.message})`,
			unverified: true,
		};
	}
	return {text: message.content ?? '', unverified: false};
}

/**
 * The author a room message or a greeting offers a direct conversation with
 * (QA F15, DF4), or undefined for one's own: writing to yourself is no
 * conversation. `me` is the account the message would be one's own under: the
 * registered address in the room (only a registered account writes there), the
 * connected account for a greeting (which, on a page in a nested world, is that
 * world's account).
 */
export function authorToMessage(
	from: string,
	me: string | undefined,
): `0x${string}` | undefined {
	const author = lower(from);
	return me && lower(me) === author ? undefined : author;
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const isAddress = (value: unknown): value is string =>
	typeof value === 'string' && ADDRESS.test(value);

/**
 * The direct conversation a clicked notification leads to: `with`, the other
 * member, and `recipient`, the account the push is for (missiv 0.5; absent in
 * an older server's push), for THIS app's domain and namespace. Undefined for
 * any other notification (a greeting, another app's).
 *
 * Two shapes reach here, both under `missiv` (QA F23, missiv's README "Push
 * notifications"):
 * - the worker's click, `data.missiv` (`MissivPushData`): the sender is the
 *   other member (missiv pushes to every member but the sender);
 * - a hand-off the page read from its URL where the worker never runs
 *   (Safari's Declarative Web Push), `MissivPushHandoff`: no `domain` (the URL
 *   is this app's own) and no sender, so the other member is the one of the
 *   two-member `conversationID` that is not the recipient, read with
 *   `membersOfConversationID` (missiv 0.10, ADR-0008: `<greater>,<lesser>`,
 *   each `0x<address>[.<handle>]`). A group's id names nobody: none.
 *
 * This app's members have no handle, so a conversation with one (another app
 * of the same domain and namespace) is none it opens.
 */
export function conversationFromNotification(
	data: unknown,
	app: {domain: string; namespace: string},
): {with: `0x${string}`; recipient?: `0x${string}`} | undefined {
	const missiv = (data as {missiv?: unknown} | undefined)?.missiv;
	const handoff = readMissivPushHandoff(missiv);
	// a hand-off has no domain; a worker's data.missiv always has one
	if (handoff && (missiv as {domain?: unknown}).domain === undefined) {
		if (handoff.namespace !== app.namespace || !isAddress(handoff.recipient)) {
			return undefined;
		}
		const recipient = lower(handoff.recipient);
		// this app's members have no handle: a thread with one is none it opens.
		// Checked before `memberOf`, which throws on a malformed handle, and the
		// hand-off comes from the URL, so a link chooses it.
		if (handoff.recipientHandle !== '') return undefined;
		const members = membersOfConversationID(handoff.conversationID);
		if (!members) return undefined;
		const me = memberOf(recipient); // cannot throw: an address, checked above
		const [a, b] = members;
		const other = sameMember(a, me) ? b : sameMember(b, me) ? a : undefined;
		if (!other || other.handle !== '') return undefined;
		return {with: other.account, recipient};
	}
	const push = missiv as
		Partial<Record<keyof MissivPushData, unknown>> | undefined;
	if (
		!push ||
		push.type !== 'message' ||
		push.domain !== app.domain ||
		push.namespace !== app.namespace ||
		!isAddress(push.sender) ||
		// this app's members have no handle: a thread with one is none it opens
		(push.senderHandle ?? '') !== '' ||
		(push.recipientHandle ?? '') !== ''
	) {
		return undefined;
	}
	return {
		with: lower(push.sender),
		recipient: isAddress(push.recipient) ? lower(push.recipient) : undefined,
	};
}

/** A click on one of this app's notifications, as `#lib/core/service-worker/index.js` publishes it. */
export type NotificationClickLike = {id: number; data?: unknown};

/** A clicked DM for an account other than the one connected (QA F23, as F22 for greetings). */
export type OtherAccountDM = {
	/** the account the push is for */
	recipient: `0x${string}`;
	/** the other member of its conversation */
	with: `0x${string}`;
	/** the account connected now, if any */
	connected: `0x${string}` | undefined;
};

/**
 * How long a click for an account waits for the connection to come back with
 * one, on a page just loaded (a tab the click opened, or a hand-off read from
 * its URL), before it is decided with none.
 */
export const ACCOUNT_WAIT_MS = 5_000;

/**
 * The last click taken from each clicks store, by whichever context took it
 * (DF12). The clicks are the app's, process-scoped like its service worker, but
 * a page with a nested world (`/offline-demo/`) builds a second app context,
 * whose messaging listens to them too: it would answer each click a second
 * time, for an account of its own. So a click is taken ONCE per app, by the
 * first context that listens (the app's own, built at start), and a context
 * that starts listening later does not replay the last one.
 */
const takenFrom = new WeakMap<object, number>();

/**
 * Open the panel on the conversation each clicked notification leads to (QA
 * F19: a DM's push opens that conversation). Every click is taken once, the one
 * already there when this subscribes included (a tab opened by the click),
 * unless another context of the app took it (`takenFrom`, DF12).
 * A push for another account than the one connected (QA F23) does not open a
 * conversation that account is not in: it goes to `onOtherAccount` (the app
 * says so and offers the switch). With no account connected yet, it waits up
 * to `waitMs` for one, since a page just loaded restores its connection after
 * the click is published. Returns the unsubscribe.
 */
export function openConversationsFromClicks(
	clicks: Readable<NotificationClickLike | undefined>,
	panel: Pick<MessagingPanel, 'openConversation'>,
	app: {domain: string; namespace: string},
	accounts?: {
		/** the account connected (any case), undefined while none */
		account: Readable<string | undefined>;
		onOtherAccount: (dm: OtherAccountDM) => void;
		waitMs?: number;
	},
): () => void {
	let pending: (() => void) | undefined;
	const stopClicks = clicks.subscribe((click) => {
		if (!click || click.id <= (takenFrom.get(clicks) ?? 0)) {
			return;
		}
		takenFrom.set(clicks, click.id);
		const conversation = conversationFromNotification(click.data, app);
		if (!conversation) {
			return;
		}
		const recipient = conversation.recipient;
		if (!accounts || !recipient) {
			panel.openConversation(conversation.with);
			return;
		}
		pending?.();
		const decide = (raw: string | undefined) => {
			const connected = raw ? lower(raw) : undefined;
			if (connected === recipient) {
				panel.openConversation(conversation.with);
			} else {
				accounts.onOtherAccount({
					recipient,
					with: conversation.with,
					connected,
				});
			}
		};
		const now = get(accounts.account);
		if (now) {
			decide(now);
			return;
		}
		let stop: (() => void) | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const cancel = () => {
			stop?.();
			clearTimeout(timer);
			if (pending === cancel) pending = undefined;
		};
		pending = cancel;
		timer = setTimeout(() => {
			cancel();
			decide(undefined);
		}, accounts.waitMs ?? ACCOUNT_WAIT_MS);
		stop = accounts.account.subscribe((raw) => {
			if (!raw || pending !== cancel) return;
			cancel();
			decide(raw);
		});
	});
	return () => {
		pending?.();
		stopClicks();
	};
}

type ChatLines = Extract<RoomState, {step: 'Connected'}>['messages'];

/**
 * THE ROOM AS THE PANEL SHOWS IT (DF13): missiv's room, keeping the lines
 * already shown while a new socket of an account connects.
 *
 * missiv's room store opens a new socket when the account changes (joining is
 * one: it is keyed by the registered account) and on a reconnect, and a new
 * socket starts at `Connecting`, then an empty list the server's newest page
 * refills line by line: "Join the chat" emptied the list and filled it again.
 * The store says when that page is all shown (`historyLoaded`, missiv 0.12;
 * the login challenge, which the server sends after the page, came before the
 * page's lines were checked and shown): until then, for an account's socket,
 * the last complete lines are shown, as a connected room not logged in yet
 * (the panel says "Joining the room..."). A socket with no account is shown as
 * it comes, as before.
 */
export function keepRoomLines(room: Readable<RoomState>): Readable<RoomState> {
	// its start sets the room's own state at once (`get(room)` here would open
	// and close a socket)
	const initial: RoomState = {step: 'Connecting', address: undefined};
	return readable<RoomState>(initial, (set) => {
		// for one subscription: a panel opened again starts from its socket
		let kept: ChatLines | undefined;
		return room.subscribe(($room) => {
			const complete = $room.step === 'Connected' && $room.historyLoaded;
			if (complete) {
				kept = $room.messages.filter((line) => !line.pending && !line.failed);
				set($room);
				return;
			}
			// a socket lost (its error said): shown as it is, "Connecting..."; an
			// error on a connected socket (a refused login) keeps the lines until
			// its page is loaded, then shows with them
			if (
				!kept ||
				kept.length === 0 ||
				$room.address === undefined ||
				($room.step === 'Connecting' && $room.error)
			) {
				set($room);
				return;
			}
			set({
				step: 'Connected',
				address: $room.address,
				loginStatus: 'LoggedOut',
				messages: kept,
				users: $room.step === 'Connected' ? $room.users : [],
				hasOlder: $room.step === 'Connected' ? $room.hasOlder : false,
				// the lines kept are the last socket's: this one's page is still loading
				historyLoaded: false,
			});
		});
	});
}

export function createMessagingPanel(
	services: MessagingServices | undefined,
): MessagingPanel {
	const state = writable<PanelState>({open: false, view: {kind: 'room'}});
	// accepted here, before the list's live inbox passed the accepted row on
	const acceptedHere = writable(new Set<string>());

	const inbox = services ? derived(services.conversations, inboxOf) : undefined;
	const room = services ? keepRoomLines(services.room) : undefined;

	const conversationView = derived(
		[state, inbox ?? writable<Inbox>({step: 'Idle'}), acceptedHere] as const,
		([$panel, $inbox, $acceptedHere]): ConversationView | undefined => {
			if (!services || $panel.view.kind !== 'conversation') {
				return undefined;
			}
			// not before the list answered: whether it is a request is not known yet,
			// and opening it in the reading mode would accept it
			if ($inbox.step !== 'Fetched') {
				return undefined;
			}
			const address = $panel.view.address;
			const item = $inbox.items.find((i) => i.address === address);
			// a conversation not in the list yet is one this account starts; a
			// rejected one is not, and showing it must not accept it
			const accepted =
				$acceptedHere.has(address) ||
				(item ? item.accepted : !$inbox.rejected.includes(address));
			return {
				address,
				accepted,
				conversation: services.conversation(address, {read: accepted}),
			};
		},
	);

	function fail(error: unknown) {
		state.update((s) => ({
			...s,
			error: error instanceof Error ? error.message : String(error),
		}));
	}

	return {
		subscribe: state.subscribe,
		inbox,
		room,
		conversationView,
		toggle() {
			state.update((s) => ({...s, open: !s.open}));
		},
		close() {
			state.update((s) => ({...s, open: false}));
		},
		show(view) {
			state.update((s) => ({...s, open: true, view, error: undefined}));
		},
		openConversation(address) {
			state.update((s) => ({
				...s,
				open: true,
				view: {kind: 'conversation', address: lower(address)},
				error: undefined,
			}));
		},
		async accept(address) {
			if (!services) return;
			try {
				await services.accept(address);
				acceptedHere.update((set) => new Set(set).add(lower(address)));
			} catch (error) {
				fail(error);
			}
		},
		async reject(address) {
			if (!services) return;
			try {
				await services.reject(address);
				if (get(state).view.kind === 'conversation') {
					state.update((s) => ({...s, view: {kind: 'direct'}}));
				}
			} catch (error) {
				fail(error);
			}
		},
		dismissError() {
			state.update((s) => ({...s, error: undefined}));
		},
	};
}

export type Composer = Readable<{sending: boolean; error?: string}> & {
	/** sends `text`; true once sent, false when refused (the error is on the store) */
	submit(text: string): Promise<boolean>;
	dismissError(): void;
};

/** A message box's sending state: one send at a time, its failure shown. */
export function createComposer(
	send: (text: string) => Promise<void>,
): Composer {
	const state = writable<{sending: boolean; error?: string}>({sending: false});
	return {
		subscribe: state.subscribe,
		async submit(text) {
			const trimmed = text.trim();
			if (!trimmed || get(state).sending) return false;
			state.set({sending: true});
			try {
				await send(trimmed);
				state.set({sending: false});
				return true;
			} catch (error) {
				state.set({
					sending: false,
					error: error instanceof Error ? error.message : String(error),
				});
				return false;
			}
		},
		dismissError() {
			state.update((s) => ({...s, error: undefined}));
		},
	};
}
