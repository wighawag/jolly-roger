# Plan: play as guest (PG)

Written 2027-01-01 by the session template-tree/play-as-guest, asked for by conquest's session. The human agreed to the idea there ("re play as guest, this could also be a template feature, no?") and approved this plan the same day: "Go, with both recommendations" (inbox item h_0NhGBD8O). The policy is `docs/plans/README.md`. Preview prefix `tf-PG*`. Not a relay: the pushes are asked. It builds on `docs/plans/automatic-account.md`.

## What it is for

A game whose players sign in may also offer "Play as guest" in its sign-in window. One press, and the player has an account kept by this browser, with gas and the play key's approval, and no other window.

Pictures, made with the real window and a button that does nothing: `assets/pg-desktop-v1.png`, and `assets/pg-phone-v1.png` (390 and 320 px). `assets/pg-phone-guest-last-v1.png` is the other place for the button.

## What a player sees

- **The button, with one line under it**: "Kept in this browser only, and lost with its data."
- **A browser that already has a guest** says "Continue as guest" and nothing under it. That is the way back after signing in with something else: the guest is never deleted.
- **After a reload**, a guest is there again with nothing asked. As today, a wallet player signs again unless they ticked "Do not ask again", and an email or Google player stays signed in unless they unticked the box.
- **The private link**, to keep the guest or move it to another device, is the line in the account menu that exists already. It shows for a guest only.
- **One guest per browser.** Another one comes only by opening a private link, which asks first, and the same window goes from one to the other.
- **A guest and a signed-in account are two players.** Nothing moves between them.

## What a game writes

```ts
export const AUTO_ACCOUNT = {
	playersSignIn: true,
	guests: true, // or, per place: (page: URL) => page.searchParams.has('game')
} satisfies AutoAccountDeclaration;
```

- Off unless the game says so AND `PUBLIC_AUTO_ACCOUNT` names the chain. No new variable. The refusals are the same: wrong chain, no node, no faucet.
- `guests` is asked with the page's address each time the choice opens.
- **For a game with its own sign-in views**: `$flow.guest` is absent where none is offered, and otherwise says whether this browser has one already. `flow.playAsGuest()` is the action. While it runs, the "waiting for your wallet" windows stay closed, a game's own included.
- **Anywhere in the app**: `autoAccount.isGuest`, a store.

## How it works

- The guest is a wallet of its own (the burner wallet's code, with its own name and its own place in storage), so a dev build may still offer the ordinary burner wallet beside it, and neither overwrites the other.
- It is kept out of every list of wallets, the one for paying included.
- "An account the browser gave" becomes a fact about the player, where today it is about the whole app. A guest is filled by the faucet, and told when it refuses. Everybody else keeps what they have now: their key is filled, they sign once, and a refusal does not stop them.
- `?burner=false` takes the button away, as it turns off the browser's account today.

**The one awkward case**: in a build with no email or Google, a player with no wallet installed. The library connects at once when it knows of one wallet only, and that would be the guest, with no choice shown. The choice is opened by our own code there. If that does not come out simply, the work stops and says so.

## Decisions, as the human took them

1. **Where the button goes.** First, above the email. Last, a 320 px phone has to scroll to find it. The cost: it is the first thing seen by players who would do better to sign in.
2. **A guest who walks to a place where guests are not offered** (conquest's persistent world). The template leaves them signed in and the game says "Sign in to play here", with `isGuest`. Rejected: the template signing them out, which would also take them off their table.

## Steps

| Step | Where | What | Done when |
|---|---|---|---|
| PG1 | jolly-roger `main` | The setting, the guest's wallet, the button, the flow's state and action, the private link for a guest | in a real browser: one press and a transaction, no other window; reload; sign out and back; with and without a wallet installed; not offered where the game says no; 390 and 320 px by touch |
| PG2 | `with/local-signer` | Approval and gas per player; the guest's sign-in is kept | the same with the play key, and a wallet player in the same build still gets what they get today |
| PG3 | the path down to template-commit-reveal `with/all-services` | Cascade, agreed first with orchestrator:templates-without-hardhat | each node's checks and browser suites pass, and nothing changes where `guests` is absent |
| PG4 | jolly-roger `with/sync`, template-commit-reveal `main` | The gaps `automatic-account.md` lists, which guests make real: the private link opens the table it was copied at, no change of player between a commit and its reveal, and what is not synced is sent before one. Goes down with PG3 | a test for each |

Then conquest is told which commit to merge. It draws its own button, and says where guests may play.

## Out

- The games themselves, `demo` and `website`.
- Moving seats or items from a guest to an account.
- A reload while a table's page cannot reach its node loses a private link just opened: it is opened again.

## Limits

- As for the automatic account: the key is unencrypted, whoever has the private link is the player, and a faucet with no captcha can be drained. A guest costs nothing to make, so that is a little easier.

## Progress log

- 2027-01-01: plan and pictures, approved.
- 2027-01-01: PG1, PG2 and PG4 built, and PG3 cascaded on `tf-PG3/*`, with the agreement of orchestrator:templates-without-hardhat. Not pushed. Every merge below `with/local-signer` is git's own but for dependency lists, and `remote.ts` at `with/embedded-chain`, which builds the connection in another function.
- As built: `core/auto-account/guest.ts` (the guest's wallet, `guest-wallet:` in storage, known to the app's connection alone; `withGuestAskedFor`, which opens the choice where the library would go straight to the only wallet), `GuestEntry.svelte`, `$flow.guest` and `flow.playAsGuest()`, `autoAccount.isGuest`. The awkward case came out simply. New direct dependency at `main`: `@etherplay/wallet-connector-ethereum`, which `@etherplay/connect` brings already. A press also gets the gas, with no first action waited for.
- A guest who goes on as somebody else is disconnected first, so a game's own "Sign in to play here" is `connection.connect()`; whoever closes that choice is signed out, and "Continue as guest" brings them back.
- PG4: unsynced data goes out before a change of player (`with/local-signer`, where the app syncs); at template-commit-reveal the link opens the table it was copied at, and no change of player while the page owes a reveal that no scheduler holds (`#lib/game/device-link`, read from `game.submission`). A game's own `DEVICE_LINK` replaces any of them.
- Checked: types, unit and browser tests, tree checks and the whole e2e at every node (template-commit-reveal `upstream/with/services`: no e2e, it is jolly-roger `with/services`). A guest by hand-written e2e, not kept, on real builds at `main`, `with/local-signer`, `with/hosted-account` and template-commit-reveal `with/all-services`, at 1280, 390 and 320 px by touch: one press, a transaction, a reload, the link in a second browser, out and back, a page that offers none, then a wallet with the sign-in not kept. Reviewed twice, read-only. Not checked: a real phone, a real email or social sign-in beside it, a real faucet, a commit held back from a change of player in a browser (by unit test and types only).
- The human asked for the table's flaky browser test to be fixed with it. `table.e2e.ts` failed about one time in three at template-commit-reveal `with/all-services`, with and without this work: the connect helper (`e2e/fixtures/test.ts`) pressed a button the last press had closed, and waited for it with no limit. Its clicks are bounded now, from jolly-roger `main` down. 8 runs of that file in a row pass, and the whole e2e again at every node.
- 2027-01-01: pushed (jolly-roger `main` 9f49048d, `with/local-signer` 1c6060b1; template-commit-reveal `with/all-services` eb2bb89d). GitHub's check then failed at template-commit-reveal: the two guest tests passed, but their fake node answered no `eth_call`, so a read of the game's own that nobody catches failed the run (`reserve.ts`, `identity.ts`). It was visible here too and taken for noise, the result being read from the count of tests and not from the exit code. The tests alone are changed, and every node passes `pnpm verify` by its exit code.
