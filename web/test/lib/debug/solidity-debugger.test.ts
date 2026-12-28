import {describe, expect, it, vi} from 'vitest';
import {debug, type Subject} from '#lib/debug/solidity/index.js';

type Loaded = {open: (...args: any[]) => {close(): void}};
const debuggers = vi.hoisted(() => ({
	load: undefined as unknown as () => Promise<unknown>,
}));
vi.mock('#lib/debug/solidity/enabled.js', () => ({
	ENABLED: true,
	loadDebugger: () => debuggers.load(),
}));

/** The overlay of a world, without the history a real one writes to. */
function world() {
	let state: {open: boolean; payload?: Subject} = {open: false};
	const listeners: ((now: typeof state) => void)[] = [];
	const set = (now: typeof state) => {
		state = now;
		listeners.forEach((listener) => listener(now));
	};
	const request = vi.fn();
	const errorDetails = {show: vi.fn()};
	const context = {
		overlays: {
			use: () => ({
				open: (payload: Subject) => set({open: true, payload}),
				close: () => set({open: false}),
				registerRenderer: () => () => {},
				subscribe(listener: (now: typeof state) => void) {
					listeners.push(listener);
					listener(state);
					return () => {};
				},
			}),
		},
		deployments: {get: () => ({contracts: {}})},
		publicClient: {request},
		ownWorld: false,
		errorDetails,
	};
	return {
		context: context as unknown as Parameters<typeof debug>[0],
		request,
		errorDetails,
		isOpen: () => state.open,
		close: () => set({open: false}),
	};
}
const subject: Subject = {transaction: `0x${'12'.repeat(32)}`};

describe('the Solidity debugger over the app', () => {
	it('asks the node of the world it is in, and closes with its overlay', async () => {
		const opened = {close: vi.fn()};
		const open = vi.fn((..._: any[]) => opened);
		debuggers.load = async () => ({open}) satisfies Loaded;
		const {context, request, close} = world();
		debug(context, subject);
		await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
		expect(open.mock.calls[0][0]).toEqual(subject);
		expect(open.mock.calls[0][1].request).toBe(request);
		close();
		expect(opened.close).toHaveBeenCalledOnce();
	});

	it('says that it could not be loaded, and is not left open', async () => {
		debuggers.load = async () => {
			throw new Error('no such file');
		};
		const {context, errorDetails, isOpen} = world();
		debug(context, subject);
		await vi.waitFor(() => expect(errorDetails.show).toHaveBeenCalledOnce());
		expect(errorDetails.show.mock.calls[0][0]).toContain('no such file');
		expect(isOpen()).toBe(false);
	});

	it('does not open once it was closed while it loaded', async () => {
		const open = vi.fn(() => ({close() {}}));
		debuggers.load = async () => ({open}) satisfies Loaded;
		const {context, close} = world();
		debug(context, subject);
		close();
		await new Promise((resolve) => setTimeout(resolve));
		expect(open).not.toHaveBeenCalled();
	});
});
