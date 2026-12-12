import {describe, expect, it, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import type {ConversationList, CurrentConversation} from '@missiv/client';
import type {Conversation, ConversationStatus} from '@missiv/common';
import {
	conversationFromNotification,
	createComposer,
	openConversationsFromClicks,
	authorToMessage,
	roomLine,
	createMessagingPanel,
	inboxOf,
	keepRoomLines,
} from '#lib/messaging/panel.js';
import type {ChatMessage, Room as RoomState} from '@missiv/client';
import type {MessagingServices} from '#lib/messaging/messaging.js';
import {getConversationID} from '@missiv/common';

const ME = '0x00000000000000000000000000000000000000aa';
const BOB = '0x00000000000000000000000000000000000000bb';
const CAROL = '0x00000000000000000000000000000000000000cc';

/** A row of ME's inbox: its status, the last seq read and the last seq, the newest message's time. */
function conversationWith(
	other: string,
	fields: {
		status: ConversationStatus;
		lastReadSeq: number;
		lastSeq: number;
		lastMessageAt: number;
	},
): Conversation {
	const account = other as `0x${string}`;
	return {
		domain: 'app.example',
		namespace: 'demo',
		// the row is ME's, with no handle
		handle: '',
		conversationID: getConversationID(ME, account),
		// missiv 0.10 (ADR-0008): a member is an account and a handle, none here
		members: [
			{account: ME, handle: ''},
			{account, handle: ''},
		],
		version: 1,
		// how far the other member read it (missiv 0.8's read receipts): not what the panel shows
		otherReadSeq: 0,
		...fields,
	};
}

describe('inboxOf', () => {
	it('names the other member of each conversation, newest first, and counts unread and requests', () => {
		const list: ConversationList = {
			step: 'Fetched',
			address: ME,
			conversations: [
				conversationWith(BOB, {
					status: 'accepted',
					lastReadSeq: 5,
					lastSeq: 9,
					lastMessageAt: 9,
				}),
				conversationWith(CAROL, {
					status: 'unaccepted',
					lastReadSeq: 0,
					lastSeq: 1,
					lastMessageAt: 12,
				}),
			],
			numUnread: 1,
			numUnaccepted: 1,
		};
		expect(inboxOf(list)).toEqual({
			step: 'Fetched',
			count: 2,
			items: [
				{address: CAROL, accepted: false, unread: false, lastMessage: 12},
				{address: BOB, accepted: true, unread: true, lastMessage: 9},
			],
			rejected: [],
		});
	});

	it('lists no rejected conversation, and names its other member apart', () => {
		const list: ConversationList = {
			step: 'Fetched',
			address: ME,
			conversations: [
				conversationWith(BOB, {
					status: 'rejected',
					lastReadSeq: 0,
					lastSeq: 2,
					lastMessageAt: 20,
				}),
			],
			numUnread: 0,
			numUnaccepted: 0,
		};
		expect(inboxOf(list)).toEqual({
			step: 'Fetched',
			count: 0,
			items: [],
			rejected: [BOB],
		});
	});

	it('is the list step before it is fetched', () => {
		expect(inboxOf({step: 'Idle'})).toEqual({step: 'Idle'});
		expect(inboxOf({step: 'Fetching', address: ME})).toEqual({
			step: 'Fetching',
		});
	});
});

function fetched(conversations: string[]): ConversationList {
	return {
		step: 'Fetched',
		address: ME,
		conversations: conversations.map((other) =>
			conversationWith(other, {
				status: 'unaccepted',
				lastReadSeq: 0,
				lastSeq: 1,
				lastMessageAt: 1,
			}),
		),
		numUnread: 0,
		numUnaccepted: conversations.length,
	};
}

function fakeServices(
	conversations: string[] = [],
	initial: ConversationList = fetched(conversations),
) {
	const list = writable<ConversationList>(initial);
	const stores = new Map<string, CurrentConversation>();
	const services = {
		room: {} as MessagingServices['room'],
		conversations: {subscribe: list.subscribe},
		conversation: vi.fn((address: string, options?: {read?: boolean}) => {
			const key = `${address}:${options?.read ?? true}`;
			if (!stores.has(key)) {
				stores.set(key, {
					subscribe: writable({}).subscribe,
				} as unknown as CurrentConversation);
			}
			return stores.get(key)!;
		}),
		accept: vi.fn(async () => {}),
		reject: vi.fn(async () => {}),
	} satisfies MessagingServices;
	return {services, list};
}

describe('createMessagingPanel', () => {
	it('opens on a conversation, which a page asks for by address', () => {
		const {services} = fakeServices();
		const panel = createMessagingPanel(services);
		expect(get(panel)).toMatchObject({open: false, view: {kind: 'room'}});
		panel.openConversation('0x00000000000000000000000000000000000000BB');
		expect(get(panel)).toMatchObject({
			open: true,
			view: {kind: 'conversation', address: BOB},
		});
		panel.toggle();
		expect(get(panel).open).toBe(false);
	});

	it('shows a conversation this account starts as accepted, read as it is shown', () => {
		const {services} = fakeServices();
		const panel = createMessagingPanel(services);
		panel.openConversation(BOB);
		const view = get(panel.conversationView);
		expect(view).toMatchObject({address: BOB, accepted: true});
		expect(services.conversation).toHaveBeenLastCalledWith(BOB, {read: true});
	});

	it('shows a request without answering it, until accepted', async () => {
		const {services} = fakeServices([BOB]);
		const panel = createMessagingPanel(services);
		const stop = panel.conversationView.subscribe(() => {});
		panel.openConversation(BOB);
		expect(get(panel.conversationView)?.accepted).toBe(false);
		expect(services.conversation).toHaveBeenLastCalledWith(BOB, {read: false});

		await panel.accept(BOB);
		expect(services.accept).toHaveBeenCalledWith(BOB);
		expect(get(panel.conversationView)?.accepted).toBe(true);
		expect(services.conversation).toHaveBeenLastCalledWith(BOB, {read: true});
		stop();
	});

	it('shows a rejected conversation without answering it: looking does not accept it', () => {
		const {services} = fakeServices([], {
			step: 'Fetched',
			address: ME,
			conversations: [
				conversationWith(BOB, {
					status: 'rejected',
					lastReadSeq: 0,
					lastSeq: 1,
					lastMessageAt: 1,
				}),
			],
			numUnread: 0,
			numUnaccepted: 0,
		});
		const panel = createMessagingPanel(services);
		const stop = panel.conversationView.subscribe(() => {});
		panel.openConversation(BOB);
		expect(get(panel.conversationView)?.accepted).toBe(false);
		expect(services.conversation).toHaveBeenLastCalledWith(BOB, {read: false});
		stop();
	});

	it('opens no conversation store before the inbox answered, so looking cannot accept a request', () => {
		const {services, list} = fakeServices([], {step: 'Fetching', address: ME});
		const panel = createMessagingPanel(services);
		const stop = panel.conversationView.subscribe(() => {});
		panel.openConversation(BOB);
		expect(get(panel.conversationView)).toBeUndefined();
		expect(services.conversation).not.toHaveBeenCalled();

		// the list answers: BOB wrote first, so it is a request, read without answering
		list.set(fetched([BOB]));
		expect(get(panel.conversationView)?.accepted).toBe(false);
		expect(services.conversation).toHaveBeenCalledTimes(1);
		expect(services.conversation).toHaveBeenLastCalledWith(BOB, {read: false});
		stop();
	});

	it('goes back to the inbox once a conversation is rejected, and shows a failure', async () => {
		const {services} = fakeServices([BOB]);
		const panel = createMessagingPanel(services);
		panel.openConversation(BOB);
		await panel.reject(BOB);
		expect(services.reject).toHaveBeenCalledWith(BOB);
		expect(get(panel).view).toEqual({kind: 'direct'});

		services.accept.mockRejectedValueOnce(new Error('missiv is down'));
		await panel.accept(BOB);
		expect(get(panel).error).toBe('missiv is down');
		panel.dismissError();
		expect(get(panel).error).toBeUndefined();
	});

	it('has no inbox when messaging is not configured', () => {
		const panel = createMessagingPanel(undefined);
		expect(panel.inbox).toBeUndefined();
		panel.openConversation(BOB);
		expect(get(panel.conversationView)).toBeUndefined();
	});
});

// QA F15: a room message's author opens a direct conversation; DF4: so does a
// greeting's, never one's own
describe('authorToMessage', () => {
	const me = '0xAbCdEf0000000000000000000000000000000001';
	const other = '0x00000000000000000000000000000000000000AA';
	it('is the author, lower case, for another account', () => {
		expect(authorToMessage(other, me)).toBe(other.toLowerCase());
	});
	it('is nothing for my own message, whatever the case', () => {
		expect(authorToMessage(me.toLowerCase(), me)).toBeUndefined();
	});
	it('is the author when I am not known', () => {
		expect(authorToMessage(me, undefined)).toBe(me.toLowerCase());
	});
});

describe('createComposer', () => {
	it('sends trimmed text once at a time, and keeps a refusal on the store', async () => {
		let release: () => void = () => {};
		const send = vi.fn(
			() => new Promise<void>((resolve) => (release = resolve)),
		);
		const composer = createComposer(send);
		const first = composer.submit('  hi  ');
		expect(get(composer).sending).toBe(true);
		expect(await composer.submit('again')).toBe(false);
		release();
		expect(await first).toBe(true);
		expect(send).toHaveBeenCalledWith('hi');
		expect(send).toHaveBeenCalledTimes(1);
		expect(await composer.submit('   ')).toBe(false);

		send.mockRejectedValueOnce(new Error('no key yet'));
		expect(await composer.submit('x')).toBe(false);
		expect(get(composer)).toEqual({sending: false, error: 'no key yet'});
	});
});

// QA F19: missiv's DM push leads to the app's root with the ids in
// `data.missiv`; the app opens the conversation from them.
describe('conversationFromNotification', () => {
	const app = {domain: 'app.example', namespace: 'demo'};
	const push = (missiv: object) => ({
		navigate: 'https://app.example/',
		missiv: {
			type: 'message',
			domain: 'app.example',
			namespace: 'demo',
			conversationID: 'id',
			messageID: 'm1',
			sender: BOB.toUpperCase().replace('0X', '0x'),
			...missiv,
		},
	});

	it('is the sender of a missiv message pushed for this app, in lower case', () => {
		expect(conversationFromNotification(push({}), app)).toEqual({
			with: BOB,
			recipient: undefined,
		});
	});

	it('is undefined for another notification, app, namespace or kind, or a malformed sender', () => {
		expect(conversationFromNotification(undefined, app)).toBeUndefined();
		expect(
			conversationFromNotification({navigate: 'demo'}, app),
		).toBeUndefined();
		expect(
			conversationFromNotification(push({domain: 'other.example'}), app),
		).toBeUndefined();
		expect(
			conversationFromNotification(push({namespace: 'other'}), app),
		).toBeUndefined();
		expect(
			conversationFromNotification(push({type: 'reaction'}), app),
		).toBeUndefined();
		expect(
			conversationFromNotification(push({sender: 'bob'}), app),
		).toBeUndefined();
	});
});

// QA F23: missiv 0.5 names the recipient, and where the worker never runs
// the page reads a hand-off (`{missiv: {type, namespace, conversationID,
// recipient}}`, no domain, no sender) from the push's URL.
describe('conversationFromNotification, missiv 0.5', () => {
	const app = {domain: 'app.example', namespace: 'demo'};
	const ALICE = '0x00000000000000000000000000000000000000aa';
	const handoff = (missiv: object = {}) => ({
		missiv: {
			type: 'message',
			namespace: 'demo',
			conversationID: getConversationID(ALICE, BOB),
			recipient: ALICE,
			...missiv,
		},
	});

	it('names the recipient of a worker click', () => {
		const data = {
			missiv: {
				type: 'message',
				domain: 'app.example',
				namespace: 'demo',
				conversationID: getConversationID(ALICE, BOB),
				messageID: 'm',
				sender: BOB,
				recipient: ALICE.replace('0x', '0X').replace('0X', '0x'),
			},
		};
		expect(conversationFromNotification(data, app)).toEqual({
			with: BOB,
			recipient: ALICE,
		});
	});

	it('reads a hand-off: the other member is the half of the conversation id that is not the recipient', () => {
		expect(conversationFromNotification(handoff(), app)).toEqual({
			with: BOB,
			recipient: ALICE,
		});
		expect(
			conversationFromNotification(handoff({recipient: BOB}), app),
		).toEqual({with: ALICE, recipient: BOB});
	});

	// missiv 0.10 (ADR-0008): the id is the two members, the greater first,
	// joined by `,`, even with no handle; the 0.6 form (the two addresses
	// concatenated) is no conversation any more
	it("reads missiv 0.10's id, `<greater>,<lesser>`, and refuses the 0.6 form", () => {
		expect(
			conversationFromNotification(
				handoff({conversationID: `${BOB},${ALICE}`}),
				app,
			),
		).toEqual({with: BOB, recipient: ALICE});
		expect(
			conversationFromNotification(
				handoff({conversationID: `${BOB}${ALICE}`}),
				app,
			),
		).toBeUndefined();
		expect(
			conversationFromNotification(
				handoff({conversationID: `${ALICE},${BOB}`}),
				app,
			),
		).toBeUndefined();
	});

	// the hand-off comes from the URL, so a link can carry anything: a handle
	// missiv would refuse, or an address in capitals, is no conversation, and
	// never a throw (a subscriber that throws stops every store of the app)
	it('is undefined, without throwing, for a malformed handle or a capitalised address in a hand-off', () => {
		expect(() =>
			conversationFromNotification(handoff({recipientHandle: 'a.b'}), app),
		).not.toThrow();
		expect(
			conversationFromNotification(handoff({recipientHandle: 'a.b'}), app),
		).toBeUndefined();
		expect(
			conversationFromNotification(
				handoff({
					// still the greater first ('b' > 'A'): only the case is wrong
					conversationID: `${BOB},${ALICE.toUpperCase().replace('0X', '0x')}`,
				}),
				app,
			),
		).toBeUndefined();
	});

	// this app's members have no handle, so a thread with one is none it opens
	it('is undefined for a conversation with a handle, from a hand-off or a click', () => {
		expect(
			conversationFromNotification(
				handoff({conversationID: `${BOB}.empire,${ALICE}`}),
				app,
			),
		).toBeUndefined();
		expect(
			conversationFromNotification(
				handoff({
					conversationID: `${BOB},${ALICE}.empire`,
					recipientHandle: 'empire',
				}),
				app,
			),
		).toBeUndefined();
		expect(
			conversationFromNotification(
				{
					missiv: {
						type: 'message',
						domain: 'app.example',
						namespace: 'demo',
						conversationID: `${BOB}.empire,${ALICE}`,
						messageID: 'm',
						sender: BOB,
						senderHandle: 'empire',
						recipient: ALICE,
					},
				},
				app,
			),
		).toBeUndefined();
	});

	it('is undefined for a hand-off of another namespace, a recipient not in it, or a group', () => {
		expect(
			conversationFromNotification(handoff({namespace: 'other'}), app),
		).toBeUndefined();
		expect(
			conversationFromNotification(handoff({recipient: CAROL}), app),
		).toBeUndefined();
		expect(
			conversationFromNotification(
				handoff({conversationID: '0x' + 'ab'.repeat(32)}),
				app,
			),
		).toBeUndefined();
		expect(
			conversationFromNotification(handoff({type: 'reaction'}), app),
		).toBeUndefined();
	});
});

describe('openConversationsFromClicks', () => {
	const app = {domain: 'app.example', namespace: 'demo'};
	const dm = (sender: string) => ({
		missiv: {
			type: 'message',
			domain: 'app.example',
			namespace: 'demo',
			conversationID: 'id',
			messageID: 'm',
			sender,
		},
	});

	it('opens each clicked DM once, the click already there included, and ignores the others', () => {
		const clicks = writable<{id: number; data?: unknown} | undefined>({
			id: 1,
			data: dm(BOB),
		});
		const panel = {openConversation: vi.fn()};
		const stop = openConversationsFromClicks(clicks, panel, app);
		expect(panel.openConversation).toHaveBeenCalledWith(BOB);

		clicks.set({id: 2, data: {navigate: 'demo'}});
		clicks.set({id: 2, data: dm(CAROL)});
		expect(panel.openConversation).toHaveBeenCalledTimes(1);

		clicks.set({id: 3, data: dm(CAROL)});
		expect(panel.openConversation).toHaveBeenLastCalledWith(CAROL);
		expect(panel.openConversation).toHaveBeenCalledTimes(2);
		stop();
	});

	// DF12: a page with a nested world (`/offline-demo/`) builds a second app
	// context, whose messaging listened to the same clicks: two notices per
	// click, for the rest of the visit.
	it('takes a click once per app: the first context that listens takes it, a later one neither takes it nor replays the last', () => {
		const clicks = writable<{id: number; data?: unknown} | undefined>(
			undefined,
		);
		const app1 = {openConversation: vi.fn()};
		const stop1 = openConversationsFromClicks(clicks, app1, app);
		clicks.set({id: 1, data: dm(BOB)});
		expect(app1.openConversation).toHaveBeenCalledTimes(1);

		const nested = {openConversation: vi.fn()};
		const stop2 = openConversationsFromClicks(clicks, nested, app);
		expect(nested.openConversation).not.toHaveBeenCalled();

		clicks.set({id: 2, data: dm(CAROL)});
		expect(app1.openConversation).toHaveBeenLastCalledWith(CAROL);
		expect(app1.openConversation).toHaveBeenCalledTimes(2);
		expect(nested.openConversation).not.toHaveBeenCalled();

		// once the first has stopped, the next context takes the next click
		stop1();
		clicks.set({id: 3, data: dm(BOB)});
		expect(nested.openConversation).toHaveBeenCalledWith(BOB);
		stop2();
	});
});

describe('openConversationsFromClicks, for another account (QA F23)', () => {
	const app = {domain: 'app.example', namespace: 'demo'};
	const ALICE = '0x00000000000000000000000000000000000000aa';
	const handoff = (recipient: string) => ({
		missiv: {
			type: 'message',
			namespace: 'demo',
			conversationID: getConversationID(ALICE, BOB),
			recipient,
		},
	});

	function setup(account: string | undefined) {
		const clicks = writable<{id: number; data?: unknown} | undefined>(
			undefined,
		);
		const connected = writable<string | undefined>(account);
		const panel = {openConversation: vi.fn()};
		const onOtherAccount = vi.fn();
		const stop = openConversationsFromClicks(clicks, panel, app, {
			account: connected,
			onOtherAccount,
			waitMs: 1000,
		});
		return {clicks, connected, panel, onOtherAccount, stop};
	}

	it('opens a DM for the connected account, and hands one for another to onOtherAccount', () => {
		const s = setup(ALICE.toUpperCase().replace('0X', '0x'));
		s.clicks.set({id: 1, data: handoff(ALICE)});
		expect(s.panel.openConversation).toHaveBeenCalledWith(BOB);

		s.clicks.set({id: 2, data: handoff(BOB)});
		expect(s.onOtherAccount).toHaveBeenCalledWith({
			recipient: BOB,
			with: ALICE,
			connected: ALICE,
		});
		expect(s.panel.openConversation).toHaveBeenCalledTimes(1);
		s.stop();
	});

	it('with no account yet, waits for the connection to come back before deciding', () => {
		vi.useFakeTimers();
		try {
			const s = setup(undefined);
			s.clicks.set({id: 1, data: handoff(ALICE)});
			expect(s.panel.openConversation).not.toHaveBeenCalled();
			s.connected.set(ALICE);
			expect(s.panel.openConversation).toHaveBeenCalledWith(BOB);

			// none comes: decided with none, said for the recipient
			s.connected.set(undefined);
			s.clicks.set({id: 2, data: handoff(ALICE)});
			vi.advanceTimersByTime(1000);
			expect(s.onOtherAccount).toHaveBeenCalledWith({
				recipient: ALICE,
				with: BOB,
				connected: undefined,
			});
			// and an account arriving later changes nothing
			s.connected.set(ALICE);
			expect(s.panel.openConversation).toHaveBeenCalledTimes(1);
			s.stop();
		} finally {
			vi.useRealTimers();
		}
	});
});

// DF13: joining opens a new socket for the account (missiv's room store is
// keyed by it), which starts at "Connecting", then an empty list the server's
// newest page refills, line by line; missiv 0.12's `historyLoaded` says when
// that page is all shown.
describe('keepRoomLines', () => {
	// missiv 0.11: a line's text is `content`, and it is keyed by its id
	const line = (content: string): ChatMessage => ({
		messageID: content,
		from: BOB,
		handle: '',
		content,
	});
	const noAccount = (messages: ChatMessage[]): RoomState => ({
		step: 'Connected',
		address: undefined,
		loginStatus: 'NoAccount',
		messages,
		users: [],
		hasOlder: false,
		historyLoaded: true,
	});

	it('keeps the lines shown while a socket for an account connects, until its newest page is loaded', () => {
		const room = writable<RoomState>({step: 'Connecting', address: undefined});
		const shown = keepRoomLines(room);
		const seen: RoomState[] = [];
		const stop = shown.subscribe((v) => seen.push(v));
		room.set(noAccount([line('a'), line('b')]));
		expect(get(shown)).toMatchObject({
			step: 'Connected',
			messages: [line('a'), line('b')],
		});

		// joined: a new socket for ME
		room.set({step: 'Connecting', address: ME});
		expect(get(shown)).toMatchObject({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedOut',
			messages: [line('a'), line('b')],
		});
		room.set({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedOut',
			messages: [],
			users: [],
			hasOlder: false,
			historyLoaded: false,
		});
		expect(get(shown)).toMatchObject({messages: [line('a'), line('b')]});
		room.set({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedOut',
			messages: [line('a')],
			users: [],
			hasOlder: false,
			historyLoaded: false,
		});
		expect(get(shown)).toMatchObject({messages: [line('a'), line('b')]});

		// the challenge does not end it: the page may still be opening (each
		// message checked against its sender's key set)
		const session = {id: 's', challenge: 'c'};
		room.set({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedOut',
			session,
			messages: [line('a')],
			users: [],
			hasOlder: false,
			historyLoaded: false,
		});
		expect(get(shown)).toMatchObject({messages: [line('a'), line('b')]});

		// logged in (or a login refused) before the page is shown: still the lines
		// kept, as a room not logged in yet
		room.set({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedIn',
			session,
			messages: [line('a')],
			users: [],
			hasOlder: false,
			historyLoaded: false,
		});
		expect(get(shown)).toMatchObject({
			loginStatus: 'LoggedOut',
			messages: [line('a'), line('b')],
		});
		room.set({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedOut',
			session,
			messages: [line('a')],
			users: [],
			hasOlder: false,
			historyLoaded: false,
			error: {message: 'login refused'},
		});
		expect(get(shown)).toMatchObject({messages: [line('a'), line('b')]});

		// the newest page loaded: the socket's own lines from then on
		room.set({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedOut',
			session,
			messages: [line('a'), line('b'), line('c')],
			users: [],
			hasOlder: false,
			historyLoaded: true,
		});
		expect(get(shown)).toMatchObject({
			messages: [line('a'), line('b'), line('c')],
		});
		room.set({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedIn',
			session,
			messages: [line('a'), line('b'), line('c')],
			users: [],
			hasOlder: false,
			historyLoaded: true,
		});
		expect(get(shown)).toMatchObject({loginStatus: 'LoggedIn'});

		// never an empty list nor "Connecting" in between
		const lengths = seen
			.slice(1)
			.map((v) => (v.step === 'Connected' ? v.messages.length : -1));
		expect(Math.min(...lengths)).toBeGreaterThan(0);
		stop();
	});

	it('says a lost socket is connecting, then keeps the lines until its newest page is loaded again', () => {
		const session = {id: 's', challenge: 'c'};
		const room = writable<RoomState>({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedIn',
			session,
			messages: [
				line('a'),
				{
					messageID: 'mine',
					from: ME,
					handle: '',
					content: 'mine',
					pending: true,
				},
			],
			users: [],
			hasOlder: false,
			historyLoaded: true,
		});
		const shown = keepRoomLines(room);
		const stop = shown.subscribe(() => {});
		room.set({
			step: 'Connecting',
			address: ME,
			error: {message: 'disconnected'},
		});
		expect(get(shown)).toMatchObject({step: 'Connecting'});
		room.set({
			step: 'Connected',
			address: ME,
			loginStatus: 'LoggedOut',
			messages: [],
			users: [],
			hasOlder: false,
			historyLoaded: false,
		});
		// a line still pending on the lost socket is not kept
		expect(get(shown)).toMatchObject({
			step: 'Connected',
			messages: [line('a')],
			historyLoaded: false,
		});
		stop();
	});

	it('keeps nothing from one subscription to the next', () => {
		const room = writable<RoomState>(noAccount([line('a')]));
		const shown = keepRoomLines(room);
		shown.subscribe(() => {})();
		room.set({step: 'Connecting', address: ME});
		const stop = shown.subscribe(() => {});
		expect(get(shown)).toEqual({step: 'Connecting', address: ME});
		stop();
	});

	it('passes the room through when there is nothing to keep, or no account to keep lines for', () => {
		const room = writable<RoomState>({step: 'Connecting', address: undefined});
		const shown = keepRoomLines(room);
		const stop = shown.subscribe(() => {});
		expect(get(shown)).toEqual({step: 'Connecting', address: undefined});
		room.set({step: 'Connecting', address: ME});
		expect(get(shown)).toEqual({step: 'Connecting', address: ME});
		room.set(noAccount([line('a')]));
		// a reader with no account: its socket's page as it comes
		const loading: RoomState = {
			step: 'Connected',
			address: undefined,
			loginStatus: 'NoAccount',
			messages: [],
			users: [],
			hasOlder: false,
			historyLoaded: false,
		};
		room.set(loading);
		expect(get(shown)).toEqual(loading);
		room.set({step: 'Connecting', address: undefined});
		expect(get(shown)).toEqual({step: 'Connecting', address: undefined});
		stop();
	});
});

// missiv 0.11 (ADR-0009): a room message is signed and checked on its own; its
// text is `content`, and one that failed the check carries `error` instead
describe('roomLine', () => {
	it('is the message\u2019s content', () => {
		expect(roomLine({content: 'hello'})).toEqual({
			text: 'hello',
			unverified: false,
		});
	});

	it('says why a message could not be verified, in place of its content', () => {
		expect(
			roomLine({error: {code: 'unverified', message: 'bad signature'}}),
		).toEqual({text: 'Unverified message (bad signature)', unverified: true});
	});
});
