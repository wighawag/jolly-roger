import {describe, it, expect} from 'vitest';
import {
	walletAutoApproves,
	activeWalletInfo,
	hasPendingWalletRequest,
	walletEntryMode,
	resolveSignInAddress,
	hasSwappedAccount,
	signInAdoptingSwap,
	signInToAccount,
	combinesAccountChoiceWithSignIn,
	effectiveAccountSelection,
	canDismissConnection,
	walletLockState,
	chainSwitchCopy,
	networkModalOpen,
	walletBeingConnected,
	retryWalletConnection,
	pickerMayOpen,
} from '../../../../src/lib/core/connection/connection-flow';

const wallet = (name: string) => ({info: {name, icon: ''}});
const addr = (n: number) =>
	`0x${n.toString(16).padStart(40, '0')}` as `0x${string}`;

/** A full `WalletInfo`, as a handle or a stamped wallet state carries it. */
const info = (name: string, autoApproves?: boolean) => ({
	uuid: `uuid:${name}`,
	name,
	icon: '',
	rdns: `test.${name.toLowerCase().replace(/\s+/g, '-')}`,
	...(autoApproves === undefined ? {} : {autoApproves}),
});
/** The offered wallets: one that never prompts, one that says nothing. */
const silentAndLoud = [
	{info: info('Silent Wallet', true)},
	{info: info('MetaMask')},
];

describe('walletAutoApproves', () => {
	it('is true once a wallet that declared autoApproves is connected', () => {
		expect(
			walletAutoApproves({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'Silent Wallet'},
				wallet: {info: info('Silent Wallet', true)},
			}),
		).toBe(true);
	});

	it('finds the chosen handle by its name before a wallet state exists', () => {
		// WaitingForWalletConnection: `wallet` is undefined, only the mechanism
		// names the wallet, and the offered list says what it is.
		expect(
			walletAutoApproves({
				step: 'WaitingForWalletConnection',
				mechanism: {type: 'wallet', name: 'Silent Wallet'},
				wallets: silentAndLoud,
			}),
		).toBe(true);
	});

	it('does not care what the wallet is called', () => {
		// The old check matched the name "Burner Wallet". A burner announced
		// under another name is still silent, and a wallet that merely calls
		// itself that is not, unless it says so.
		expect(
			walletAutoApproves({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'Dev Burner'},
				wallet: {info: info('Dev Burner', true)},
			}),
		).toBe(true);
		expect(
			walletAutoApproves({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'Burner Wallet'},
				wallet: {info: info('Burner Wallet')},
			}),
		).toBe(false);
	});

	it('is false for a wallet that prompts, or one it cannot identify', () => {
		expect(
			walletAutoApproves({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'MetaMask'},
				wallets: silentAndLoud,
			}),
		).toBe(false);
		expect(
			walletAutoApproves({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'Unlisted'},
				wallets: silentAndLoud,
			}),
		).toBe(false);
		expect(
			walletAutoApproves({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'Silent Wallet'},
			}),
		).toBe(false);
	});

	it('is false before a wallet is picked, and for a non-wallet mechanism', () => {
		for (const step of ['Idle', 'MechanismToChoose'] as const) {
			expect(
				walletAutoApproves({
					step,
					mechanism: {type: 'wallet', name: 'Silent Wallet'},
					wallets: silentAndLoud,
				}),
			).toBe(false);
		}
		expect(
			walletAutoApproves({
				step: 'SignedIn',
				mechanism: {type: 'email', name: 'Silent Wallet'},
				wallets: silentAndLoud,
			}),
		).toBe(false);
	});

	it('does not guess by name when the wallet state carries no info', () => {
		// connect leaves `wallet.info` absent when it cannot tell which handle the
		// provider came from; borrowing a same-named handle's flag would silence a
		// request the user is really being asked about.
		expect(
			walletAutoApproves({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'Silent Wallet'},
				wallet: {},
				wallets: silentAndLoud,
			}),
		).toBe(false);
	});

	it('is false while no wallet is named yet (WalletToChoose)', () => {
		expect(
			walletAutoApproves({
				step: 'WalletToChoose',
				mechanism: {type: 'wallet'},
				wallets: silentAndLoud,
			}),
		).toBe(false);
	});

	it('prefers the stamped info over the list', () => {
		expect(
			activeWalletInfo({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'Silent Wallet'},
				wallet: {info: info('Silent Wallet')},
				wallets: silentAndLoud,
			})?.autoApproves,
		).toBeUndefined();
	});
});

describe('hasPendingWalletRequest', () => {
	it('is true when there are pending requests and the wallet prompts', () => {
		expect(
			hasPendingWalletRequest({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'MetaMask'},
				pendingRequests: [{}],
			}),
		).toBe(true);
	});

	it('is false when there are no pending requests', () => {
		expect(
			hasPendingWalletRequest({
				step: 'WalletConnected',
				pendingRequests: [],
			}),
		).toBe(false);
	});

	it('is suppressed for a wallet that never prompts', () => {
		expect(
			hasPendingWalletRequest({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'Silent Wallet'},
				wallets: silentAndLoud,
				pendingRequests: [{}],
			}),
		).toBe(false);
	});
});

describe('walletEntryMode', () => {
	it('is none with no wallets (regardless of other options)', () => {
		expect(walletEntryMode([], false)).toBe('none');
		expect(walletEntryMode([], true)).toBe('none');
	});
	it('is single with exactly one wallet (regardless of other options)', () => {
		expect(walletEntryMode([wallet('MetaMask')], false)).toBe('single');
		expect(walletEntryMode([wallet('MetaMask')], true)).toBe('single');
	});
	it('shows the list directly when wallets are the only option', () => {
		expect(walletEntryMode([wallet('MetaMask'), wallet('Rabby')], false)).toBe(
			'list',
		);
	});
	it('collapses behind a button when sharing the modal with other options', () => {
		expect(walletEntryMode([wallet('MetaMask'), wallet('Rabby')], true)).toBe(
			'collapsed',
		);
	});
});

describe('resolveSignInAddress', () => {
	it('uses the connected account when no swap happened', () => {
		expect(
			resolveSignInAddress({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'MetaMask', address: addr(1)},
				wallet: {},
			}),
		).toBe(addr(1));
	});

	it('prefers the swapped-to account over the stale mechanism address', () => {
		expect(
			resolveSignInAddress({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'MetaMask', address: addr(1)},
				wallet: {accountChanged: addr(2)},
			}),
		).toBe(addr(2));
	});

	it('is undefined when neither is available', () => {
		expect(resolveSignInAddress({step: 'WalletToChoose'})).toBeUndefined();
	});
});

describe('hasSwappedAccount', () => {
	it('is true when accountChanged is set', () => {
		expect(
			hasSwappedAccount({
				step: 'WalletConnected',
				wallet: {accountChanged: addr(2)},
			}),
		).toBe(true);
	});
	it('is false when accountChanged is absent', () => {
		expect(hasSwappedAccount({step: 'WalletConnected', wallet: {}})).toBe(
			false,
		);
	});
});

describe('combinesAccountChoiceWithSignIn', () => {
	it('combines under a sign-in target', () => {
		expect(combinesAccountChoiceWithSignIn({targetStep: 'SignedIn'})).toBe(
			true,
		);
	});
	it('keeps the plain picker for wallet-only auth', () => {
		expect(
			combinesAccountChoiceWithSignIn({targetStep: 'WalletConnected'}),
		).toBe(false);
	});
});

describe('effectiveAccountSelection', () => {
	const accounts = [addr(1), addr(2), addr(3)];

	it("follows the wallet's active account (first) when the user has not picked", () => {
		expect(effectiveAccountSelection(accounts, undefined)).toBe(addr(1));
	});

	it('honours an explicit user choice', () => {
		expect(effectiveAccountSelection(accounts, addr(3))).toBe(addr(3));
	});

	it('matches the user choice case-insensitively', () => {
		const upper = addr(2).toUpperCase().replace('0X', '0x') as `0x${string}`;
		expect(effectiveAccountSelection(accounts, upper)).toBe(upper);
	});

	it('falls back to the active account when the choice left the list', () => {
		expect(effectiveAccountSelection([addr(1), addr(3)], addr(2))).toBe(
			addr(1),
		);
	});

	it('is undefined with no accounts', () => {
		expect(effectiveAccountSelection([], undefined)).toBeUndefined();
	});
});

describe('signInToAccount', () => {
	function makeStore(initial: any) {
		let value = initial;
		const subs = new Set<(v: any) => void>();
		const set = (v: any) => {
			value = v;
			for (const s of subs) s(value);
		};
		return {
			set,
			get: () => value,
			subscribe(run: (v: any) => void) {
				subs.add(run);
				run(value);
				return () => subs.delete(run);
			},
		};
	}

	it('adopts the account, waits for it to settle, then signs', async () => {
		const store = makeStore({
			step: 'ChooseWalletAccount',
			wallet: {accounts: [addr(1), addr(2)]},
		});
		const calls: string[] = [];
		const connection = {
			subscribe: store.subscribe,
			connectToAddress: (address: `0x${string}`) => {
				calls.push(`connectToAddress:${address}`);
				store.set({
					step: 'WalletConnected',
					mechanism: {type: 'wallet', name: 'MetaMask', address},
					wallet: {},
				});
			},
			requestSignature: async () => {
				calls.push('requestSignature');
			},
		};

		await signInToAccount(connection as never, addr(2));

		expect(calls).toEqual([`connectToAddress:${addr(2)}`, 'requestSignature']);
	});

	it('does not sign an account the connection restored as signed in', async () => {
		// `rememberSignedInAccounts`: connect goes WalletConnected then SignedIn
		// in the same tick for an account signed in earlier in this tab, and
		// requestSignature would throw on the SignedIn step.
		const store = makeStore({
			step: 'ChooseWalletAccount',
			wallet: {accounts: [addr(1), addr(2)]},
		});
		const calls: string[] = [];
		const connection = {
			subscribe: store.subscribe,
			connectToAddress: (address: `0x${string}`) => {
				calls.push(`connectToAddress:${address}`);
				store.set({
					step: 'WalletConnected',
					mechanism: {type: 'wallet', name: 'MetaMask', address},
					wallet: {},
				});
				store.set({
					step: 'SignedIn',
					mechanism: {type: 'wallet', name: 'MetaMask', address},
					account: {address},
					wallet: {},
				});
			},
			requestSignature: async () => {
				calls.push('requestSignature');
				throw new Error('invalid step: SignedIn');
			},
		};

		await signInToAccount(connection as never, addr(2));

		expect(calls).toEqual([`connectToAddress:${addr(2)}`]);
	});

	it('rejects (and does not sign) if the flow is cancelled while adopting', async () => {
		const store = makeStore({
			step: 'ChooseWalletAccount',
			wallet: {accounts: [addr(1), addr(2)]},
		});
		const calls: string[] = [];
		const connection = {
			subscribe: store.subscribe,
			connectToAddress: () => {
				store.set({step: 'Idle'});
			},
			requestSignature: async () => {
				calls.push('requestSignature');
			},
		};

		await expect(signInToAccount(connection as never, addr(2))).rejects.toThrow(
			/cancelled/,
		);
		expect(calls).toEqual([]);
	});
});

describe('signInAdoptingSwap', () => {
	// A tiny writable-store stand-in exposing only the surface the action uses.
	function makeStore(initial: any) {
		let value = initial;
		const subs = new Set<(v: any) => void>();
		const set = (v: any) => {
			value = v;
			for (const s of subs) s(value);
		};
		return {
			set,
			get: () => value,
			subscribe(run: (v: any) => void) {
				subs.add(run);
				run(value);
				return () => subs.delete(run);
			},
		};
	}

	it('signs directly when there was no swap', async () => {
		const store = makeStore({
			step: 'WalletConnected',
			mechanism: {type: 'wallet', name: 'MetaMask', address: addr(1)},
			wallet: {},
		});
		const calls: string[] = [];
		const connection = {
			subscribe: store.subscribe,
			connectToAddress: () => calls.push('connectToAddress'),
			requestSignature: async () => {
				calls.push('requestSignature');
			},
		};

		await signInAdoptingSwap(connection as never);

		expect(calls).toEqual(['requestSignature']);
	});

	it('does nothing when the connection is already signed in (a remembered account)', async () => {
		const store = makeStore({
			step: 'SignedIn',
			mechanism: {type: 'wallet', name: 'MetaMask', address: addr(1)},
			account: {address: addr(1)},
			wallet: {},
		});
		const calls: string[] = [];
		const connection = {
			subscribe: store.subscribe,
			connectToAddress: () => calls.push('connectToAddress'),
			requestSignature: async () => {
				calls.push('requestSignature');
			},
		};

		await signInAdoptingSwap(connection as never);

		expect(calls).toEqual([]);
	});

	it('adopts the swapped account then signs in one action', async () => {
		const store = makeStore({
			step: 'WalletConnected',
			mechanism: {type: 'wallet', name: 'MetaMask', address: addr(1)},
			wallet: {accountChanged: addr(2)},
		});
		const calls: string[] = [];
		const connection = {
			subscribe: store.subscribe,
			connectToAddress: (address: `0x${string}`) => {
				calls.push('connectToAddress');
				// Simulate the store settling on the adopted account.
				store.set({
					step: 'WalletConnected',
					mechanism: {type: 'wallet', name: 'MetaMask', address},
					wallet: {},
				});
			},
			requestSignature: async () => {
				calls.push('requestSignature');
			},
		};

		await signInAdoptingSwap(connection as never);

		expect(calls).toEqual(['connectToAddress', 'requestSignature']);
		expect(store.get().mechanism.address).toBe(addr(2));
	});

	it('rejects if the flow is cancelled while adopting', async () => {
		const store = makeStore({
			step: 'WalletConnected',
			mechanism: {type: 'wallet', name: 'MetaMask', address: addr(1)},
			wallet: {accountChanged: addr(2)},
		});
		const connection = {
			subscribe: store.subscribe,
			connectToAddress: () => {
				store.set({step: 'Idle'});
			},
			requestSignature: async () => {},
		};

		await expect(signInAdoptingSwap(connection as never)).rejects.toThrow(
			/cancelled/,
		);
	});
});

describe('canDismissConnection: not losing a flow to a stray click', () => {
	// A wallet opens in its own window and takes the focus, so the first click
	// back on the page lands outside whatever dialog is up - which a dialog reads
	// as "close me". Cancelling there throws away a request the user has already
	// started answering, and the only symptom is that the flow silently stops.
	it('refuses a dismissal while the wallet is being waited on', () => {
		for (const step of [
			'WaitingForWalletConnection',
			'WaitingForSignature',
			'PopupLaunched',
		] as const) {
			expect(canDismissConnection({step}), step).toBe(false);
		}
	});

	it('refuses one while a wallet request is pending', () => {
		expect(
			canDismissConnection({
				step: 'WalletConnected',
				mechanism: {type: 'wallet', name: 'MetaMask'},
				pendingRequests: [{}],
			}),
		).toBe(false);
	});

	it('allows one while connecting to a wallet that never prompts', () => {
		// hasPendingWalletRequest suppresses itself for a wallet that declared
		// autoApproves, so a pending request there does not freeze the flow.
		// Nothing is waiting on a human in another window, so there is nothing to
		// protect.
		expect(
			canDismissConnection({
				step: 'ChooseWalletAccount',
				mechanism: {type: 'wallet', name: 'Silent Wallet'},
				wallet: {info: info('Silent Wallet', true)},
				pendingRequests: [{}],
			}),
		).toBe(true);
	});

	it('allows one on the steps that are simply waiting for the user', () => {
		// Choosing a wallet, choosing an account, confirming a sign-in: nothing is
		// in flight, so clicking away means what it says.
		for (const step of [
			'WalletToChoose',
			'MechanismToChoose',
			'ChooseWalletAccount',
			'WalletConnected',
		] as const) {
			expect(canDismissConnection({step}), step).toBe(true);
		}
	});
});

describe('walletLockState: a locked wallet is not a connected one', () => {
	// The bug this exists for: locking keeps `step: 'WalletConnected'`, so every
	// `isTargetStepReached` branch in the navbar rendered a locked wallet exactly
	// like a working one. Measured with a transaction parked and the wallet
	// locked: the navbar showed a balance, and the page offered no Connect, no
	// Unlock and no hint that the wallet was refusing everything.
	it('reads a connected wallet as unlocked', () => {
		expect(
			walletLockState({step: 'WalletConnected', wallet: {status: 'connected'}}),
		).toBe('unlocked');
	});

	it('reads a locked wallet as locked, whatever the step says', () => {
		// The step deliberately still says WalletConnected here. That is the whole
		// trap: this is the state the rest of the app calls "connected".
		expect(
			walletLockState({
				step: 'WalletConnected',
				wallet: {status: 'locked', unlocking: false},
			}),
		).toBe('locked');
	});

	it('separates unlocking, so the remedy is not offered twice', () => {
		// The wallet's own password prompt is up. A live Unlock button invites a
		// second `unlock()` that does nothing the user can see.
		expect(
			walletLockState({
				step: 'WalletConnected',
				wallet: {status: 'locked', unlocking: true},
			}),
		).toBe('unlocking');
	});

	it('does NOT treat disconnected as locked', () => {
		// Different remedy, and offering the wrong one is a dead end the user
		// cannot tell from a broken app: disconnected means the wallet revoked this
		// site, which needs a fresh connect (a permission prompt), where locked
		// needs an unlock (a password prompt).
		expect(
			walletLockState({
				step: 'WalletConnected',
				wallet: {status: 'disconnected'},
			}),
		).toBe('unlocked');
	});

	it('says unlocked when there is no wallet at all', () => {
		// Every wallet-less step: nothing to unlock, and the Connect path is right.
		expect(walletLockState({step: 'Idle'})).toBe('unlocked');
		expect(walletLockState({step: 'WalletToChoose'})).toBe('unlocked');
	});
});

describe('chainSwitchCopy: adding a network is not switching to one', () => {
	// @etherplay/connect 0.11.2 publishes WHICH of the two chain prompts is up,
	// and documents that a consumer wording them the same way asks the user to
	// approve something other than what their wallet is showing. This app said
	// "Switching..." for both, over one sentence about "the network switch".
	it('names adding while the wallet is asking to add', () => {
		const copy = chainSwitchCopy({
			step: 'WalletConnected',
			wallet: {switchingChain: 'addingChain'},
		});
		expect(copy.action).toContain('Adding');
		expect(copy.hint).toContain('add it first');
		expect(copy.busy).toBe(true);
	});

	it('names switching while the wallet is asking to switch', () => {
		const copy = chainSwitchCopy({
			step: 'WalletConnected',
			wallet: {switchingChain: 'switchingChain'},
		});
		expect(copy.action).toBe('Switching...');
		expect(copy.hint).toContain('approve the network switch');
		expect(copy.busy).toBe(true);
	});

	it('hedges before anything has been asked', () => {
		// Nothing is up yet, and a wallet already on this network may not prompt at
		// all, so this is the one place "might" is the honest word.
		const copy = chainSwitchCopy({
			step: 'WalletConnected',
			wallet: {switchingChain: false},
		});
		expect(copy.action).toBe('Switch Network');
		expect(copy.hint).toContain('might prompt');
		expect(copy.busy).toBe(false);
	});

	it('names the account grant while the wallet asks to connect the site again', () => {
		// @etherplay/connect 0.22.0: after adding a chain, MetaMask (since 13.55,
		// MetaMask/metamask-extension#47773) gives the site no account there, so
		// the library asks the user to connect the site again. That is neither an
		// add nor a switch: the wallet shows its connect screen.
		const copy = chainSwitchCopy({
			step: 'WalletConnected',
			wallet: {switchingChain: 'grantingAccounts'},
		});
		expect(copy.title).toMatch(/account/i);
		expect(copy.hint).toContain('use your account on this network');
		expect(copy.busy).toBe(true);
	});

	it('titles the modal as a network switch otherwise', () => {
		for (const switchingChain of [
			'addingChain',
			'switchingChain',
			false,
		] as const) {
			const copy = chainSwitchCopy({
				step: 'WalletConnected',
				wallet: {switchingChain},
			});
			expect(copy.title).toBe('Switch Network Required');
		}
	});
});

describe('networkModalOpen: the chain prompts, the account grant included', () => {
	const base = {
		step: 'WalletConnected' as const,
		mechanism: {type: 'wallet'},
	};

	it('is open while the wallet is on the wrong chain', () => {
		expect(
			networkModalOpen(
				{...base, wallet: {invalidChainId: true, switchingChain: false}},
				true,
			),
		).toBe(true);
	});

	it('stays open while the wallet asks to grant the account, though the chain is right', () => {
		// The library publishes `grantingAccounts` AFTER the switch, when
		// `invalidChainId` is already false: without this the modal closed and
		// MetaMask's connect screen came up with nothing in the app saying why.
		expect(
			networkModalOpen(
				{
					...base,
					wallet: {invalidChainId: false, switchingChain: 'grantingAccounts'},
				},
				true,
			),
		).toBe(true);
	});

	it('stays open between the add and the grant, while any chain prompt is in flight', () => {
		// The library keeps `addingChain` after the add resolves, through its
		// probe for MetaMask #47773, and only then publishes `grantingAccounts`;
		// MetaMask may already report the new chain by then. Closing in that gap
		// made the modal blink shut and reopen on the grant.
		for (const switchingChain of ['addingChain', 'switchingChain'] as const) {
			expect(
				networkModalOpen(
					{...base, wallet: {invalidChainId: false, switchingChain}},
					true,
				),
			).toBe(true);
		}
	});

	it('is closed on the right chain with nothing asked (a fixed MetaMask, any other wallet)', () => {
		expect(
			networkModalOpen(
				{...base, wallet: {invalidChainId: false, switchingChain: false}},
				true,
			),
		).toBe(false);
	});

	it('is closed before the target step and for a non-wallet mechanism', () => {
		const wrongChain = {invalidChainId: true, switchingChain: false as const};
		expect(networkModalOpen({...base, wallet: wrongChain}, false)).toBe(false);
		expect(
			networkModalOpen(
				{...base, mechanism: {type: 'email'}, wallet: wrongChain},
				true,
			),
		).toBe(false);
		expect(
			networkModalOpen(
				{
					...base,
					mechanism: {type: 'email'},
					wallet: {invalidChainId: false, switchingChain: 'grantingAccounts'},
				},
				true,
			),
		).toBe(false);
	});
});

describe('walletBeingConnected / retryWalletConnection: "Try again" on a failed connect', () => {
	it('names the wallet only while an attempt is waiting on it', () => {
		expect(
			walletBeingConnected({
				step: 'WaitingForWalletConnection',
				mechanism: {type: 'wallet', name: 'Burner Wallet'},
			}),
		).toBe('Burner Wallet');
		// The resting steps a failure lands on say nothing about it, which is why
		// the flow remembers the answer above.
		for (const step of [
			'MechanismToChoose',
			'WalletToChoose',
			'Idle',
		] as const) {
			expect(walletBeingConnected({step})).toBeUndefined();
		}
		expect(
			walletBeingConnected({
				step: 'WaitingForWalletConnection',
				mechanism: {type: 'wallet'},
			}),
		).toBeUndefined();
	});

	it('clears the error, then connects to the same wallet', async () => {
		const calls: string[] = [];
		const connection = {
			clearError: () => calls.push('clearError'),
			connect: async (mechanism: unknown) => {
				calls.push(`connect ${JSON.stringify(mechanism)}`);
			},
		};
		retryWalletConnection(connection as any, 'Burner Wallet');
		expect(calls).toEqual([
			'clearError',
			'connect {"type":"wallet","name":"Burner Wallet"}',
		]);
	});

	it('falls back to an ordinary wallet connect with no wallet remembered', () => {
		const mechanisms: unknown[] = [];
		retryWalletConnection(
			{
				clearError: () => {},
				connect: async (mechanism: unknown) => {
					mechanisms.push(mechanism);
				},
			} as any,
			undefined,
		);
		expect(mechanisms).toEqual([{type: 'wallet'}]);
	});

	it('does not leak a rejection from a second failure', async () => {
		// The second failure rests on the connection with its own reason, which
		// is what the modal renders. Nothing here handles the rejection: without
		// the helper's own catch, vitest reports it as unhandled and fails.
		retryWalletConnection(
			{
				clearError: () => {},
				connect: () => Promise.reject(new Error('failed again')),
			} as any,
			'Burner Wallet',
		);
		const unhandled: unknown[] = [];
		const record = (reason: unknown) => unhandled.push(reason);
		process.on('unhandledRejection', record);
		await new Promise((resolve) => setTimeout(resolve, 10));
		process.off('unhandledRejection', record);
		expect(unhandled).toEqual([]);
	});
});

describe('pickerMayOpen: the pickers wait for the failure modal', () => {
	it('opens on the choosing steps only while no failure is shown', () => {
		for (const step of ['WalletToChoose', 'MechanismToChoose'] as const) {
			expect(pickerMayOpen({step}, false)).toBe(true);
			// QA F24: both open together put the picker over the failure.
			expect(pickerMayOpen({step}, true)).toBe(false);
		}
		for (const step of [
			'Idle',
			'WaitingForWalletConnection',
			'WalletConnected',
		] as const) {
			expect(pickerMayOpen({step}, false)).toBe(false);
		}
	});
});
