# Plan: an automatic account, so a player can just jump in (AA)

Written 2026-12-30 by the session private-dual/ui-shell, approved by the human the same day (the order, the name `PUBLIC_AUTO_ACCOUNT`, and the cascade going with the next update of every project). The policy is `docs/plans/README.md`. Preview prefix `tf-AA*`. Not a relay: the pushes are asked.

## What it is for

On a chain whose money is worth nothing, a player opens the page and plays: no wallet, no pop-up, no faucet to find. Two games have each written this already: the duel (`web/src/routes/duel/lib/guest.ts`) and Roar & Riposte (`web/src/lib/game/acquire/quiet-setup.ts`).

## Decisions

1. **The account belongs on jolly-roger `main`.** It is a full account whose key the browser keeps (the burner wallet). It pays stakes, approves tokens and wagers them, and never prompts.
2. **It has a setting of its own.** Having a faucet does not turn it on.
3. **Each game adds what else its players need**, such as minting a test token. The template knows nothing of tokens.
4. **No promise about moving progress to another account.** A game that also offers sign-in has two separate players.
5. **The "continue on another device" link goes in the template too**, as an optional piece, after the account.

## How it works

**The setting: `PUBLIC_AUTO_ACCOUNT=<chain id>`**, empty by default. The app refuses to start, and says why, when:

- the id is not the one of the chain the app is built for;
- there is no node for the burner wallet, or no faucet API to get gas from.

Naming the chain is the safeguard: a setting copied to a build for another chain stops that build from running.

**Getting ready**, on the player's first action, or on load for a browser that already has a player:

| Step | Where |
|---|---|
| 1. Connect the browser's account, without a dialog | `main` |
| 2. Get gas when it holds too little, asking again a few times when the faucet is busy | `main` |
| 3. Approve the browser's play key, and give it part of the gas | `with/local-signer` |
| 4. The game's own step, if it has one | the game, through `#app-specific` |

The page gets one store saying which step is under way, and one error message fit to show to a player. The wallet dialogs that mean nothing here stay hidden, and running out of gas asks the faucet again instead of opening the "not enough funds" dialog.

**Why keep the play key**, when this account never prompts: guests and wallet players then run the same game code.

## Steps

| Step | Where | What | Done when |
|---|---|---|---|
| AA0 | template-svelte `main` | Unit tests stop overwriting a running dev server's settings (below) | a dev server started with `playnet` is still on playnet after `pnpm test:unit` |
| AA1 | jolly-roger `main` | The setting, its refusals, steps 1, 2 and 4 | an e2e test opens the page in a fresh browser and sends a transaction with no dialog; each refusal has a test |
| AA2 | `with/local-signer` | Step 3 | the same test, with an action sent by the play key |
| AA3 | the other branches and repositories | Cascade AA0 to AA2 | each one's checks pass, with the setting empty nothing changes |
| AA4 | the duel | Replace `guest.ts`; "guest" no longer means "no stakes" | a playnet match with no stake, and a local one with an ETH stake, both on automatic accounts |
| AA5 | Roar & Riposte | Its players sign in, so it takes only the gas and approval steps, not the account | its own tests pass, `quiet-setup.ts` is gone |
| AA6 | jolly-roger `main`, then the duel | The "continue on another device" link, moved from the duel (`private-link.ts`) | a player goes on in a second browser |
| AA7 | jolly-roger `main` | Receipts are asked for by the chain's own block time | a transaction on a chain with 1 s blocks is not waited for 4 s |
| AA8 | the duel | An open page stops asking playnet about its transaction once it is final | measured in a browser, before and after |
| AA9 | jolly-roger `main`, then `with/local-signer` | An app may say its players sign in themselves (`playersSignIn` in its `AUTO_ACCOUNT`): they get the gas and approval steps and no account; AA5 waits for it | the sign-in choice opens in a real browser with the variable on, and a faucet that refused is asked again without a reload |
| AA11 | jolly-roger `with/local-signer`, `with/embedded-chain`, `with/sync`, `integration`, then template-commit-reveal `main` and `with/fuzd` | AA6 and AA9 carried down the one path Roar & Riposte takes its updates from; the other branches and the games wait for the next full update | each node's checks and browser suites pass, and AA9's test passes in a game that exports no `lobby` |

**AA5 sets a constraint on AA1 and AA2**: the gas and approval steps must work for an account the player signed in with, not only for an automatic one.

## AA0: the settings bug

Measured on 2026-12-30 in the duel. SvelteKit writes the public settings to `web/.svelte-kit/generated/dev/env`, and Vitest writes the same files as the dev server. Tests run without a mode, so they empty every setting that comes from a mode's file, and the running page changes under the developer: a playnet page went from guest play to asking for a wallet. `pnpm check` does not do it.

The fix: a folder of its own for Vitest, `outDir` in `web/kit.config.ts` when `VITEST` is set. SvelteKit also points the tsconfig ours extends at the last `outDir` that ran, so `web/tsconfig.json` says its `rootDirs` itself. `web/test/dev-server-files.test.ts` holds both.

## AA6: "continue on another device", as approved

The human approved the mock on 2026-12-31 ("Go, build it like this", inbox item h_5no2YoPh): `assets/aa6-phone-v1.png` and `assets/aa6-desktop-v1.png`. Their words for it: "please do not make it take space if possible, maybe a menu option ? and make sure this is easily customizable per gaem ?"

- **Template**: one line in the account menu (`ui/navbar/navbar.svelte`), which opens a window: the private link with its warning and a copy button, and the other players of this browser when there are any.
- **Duel**: a "your player" button in its bar (`DuelNavbar.svelte`, which shows a guest no account control today) opens the same window, with the duel's backup and "leave match" added. The box at the bottom of the page goes. While waiting for an opponent, one sentence with a link that opens the window replaces the box (`PrivateLink.svelte`, used twice in `+page.svelte`).
- **A private link opened where there is a player already** is asked about in a window, not on the page. So is a broken link said.
- **Per game, no shared file edited**: its words, where it opens from, what it adds, or none at all, by an optional export of `#app-specific`, read as `context/auto-account.ts` reads `AUTO_ACCOUNT`.
- **Only where `PUBLIC_AUTO_ACCOUNT` is set**, which is empty by default. No second setting: the human chose this over one of its own.

To keep from the duel (`routes/duel/lib/private-link.ts`, `ready.ts`, and their tests): the secret in the fragment only, out of the address bar at once, a checksum so that a cut link opens nobody, never logged; a switch never loses a player; what is not yet synced is sent before a switch; switching is off while an action runs; whoever the kept sign-in brings back is checked against the player this browser has (`comeBack`). Links and players that exist must go on working: `#private=` and the storage key `duel:other-players` are the duel's today.

## Limits

- **The key is stored unencrypted in the browser.** That is fine for worthless money, and the reason for the refusals above.
- **Clearing the browser loses the player**, until AA6 gives them a link to keep.
- **Whoever has that link is the player.** The page has to say so, as the duel's does.
- **A faucet without a captcha can be drained.** It holds only what it is given, and the duel's allows one claim a day per address.
- **Token wagers in the duel need a contract change**: its stakes are in ETH only. That is not part of this plan.

## Progress log

- 2026-12-30: AA0 built on template-svelte `tf-AA0/main`. Reproduced first with a dev server and a value of its own: `pnpm test` emptied it, and no longer does. Tried on jolly-roger `main` too: the server and browser projects leave the dev server's folder alone, and its only failing test is the check that a shared file is the stem's.
- 2026-12-30: AA0 pushed (template-svelte `main` 085f321). AA1 built on jolly-roger `tf-AA1/main` c35a5f31, reviewed three times; not pushed, the human approves it first. As built: it sits behind the connection's `connect()` and `ensureConnected()` (`core/auto-account`), so no call site changes; an app's own step and gas needs are an optional `AUTO_ACCOUNT` of `#app-specific`, whose `setup` sends with the services it is given. "Preparing Transaction" is hidden too. The funds dialog still opens in one case: the faucet gave, and it is not enough for what is being sent (a stake). Its e2e is a run of its own (`pnpm test:e2e:auto-account`), since the setting is read at build time. For AA2: the target step is already handled (signing in at once), the play key's approval goes between the gas and `setup`. `PUBLIC_AUTO_ACCOUNT=dev` names any local dev chain, whose id may change at each start.
- 2026-12-30: AA1 pushed (jolly-roger `main` c35a5f31, then 6b7dac10: a variable named `$state` had failed `svelte-conventions-boundary.test.ts`, which reads tracked files only, so run the unit tests again once committed). AA2 built on `tf-AA2/with/local-signer` e1d70f99, a merge of `main` too, reviewed twice; not pushed. As built (`ui/delegation/play-key.ts`): the account given registers the key and gives it its part of one claim; a player's own account is never funded nor sent from, its key is, and it signs once; whatever cannot be done in silence is left to the ordinary flow. No call site changes. For AA5: that second half is what Roar & Riposte needs.
- 2026-12-31: AA7 pushed (jolly-roger `main` 1e48996d): `pollingIntervalOf` in `core/connection/block-time.ts`, half the chain's declared block time, between half a second and viem's 4 seconds.
- 2026-12-31: AA4 pushed and live (private-dual-in-the-dark `main` 6cca28e7): `guest.ts` is gone, the duel's players are given their account by the template, and may play for a stake.
- 2026-12-31: AA8 pushed and live (private-dual-in-the-dark `main` 7bcc2d4f). Playnet declares `finality: 1`, the value its operator's page gives (`etherplay-boxes` README, "When a transaction is final"). Each transaction's block there is followed by one empty block about a second later, then by one every 300 s, so the default of 12 waits up to about 55 minutes when nobody else plays. Measured in Chromium on playnet, creating a match (two transactions). Before: the observer made about 540 requests a minute (2,296 in all) and stopped after about 4 minutes only because others were playing (12 blocks had passed); alone it would go on for up to 55 minutes. After: 21 requests, the last one 2.2 s after the last transaction. Receipt polling is not part of it: it ends with the receipt. Any other app on playnet needs the same line, and neither has it on `main`: Roar & Riposte and conquest. Found beside it, not changed: the duel page's own reads (`lib/duel/state.ts`, `routes/duel/lib/history.ts`) were about 1,070 requests a minute in the foreground, for as long as a match was open, since it reads the unfinished ones of the last 20 matches again every 1.5 s, three calls each.
- 2026-12-31: AA10 built on private-dual-in-the-dark `tf-AA9/main` (AA9 is an app whose players sign in themselves, at jolly-roger), reviewed twice, not pushed: the duel's page reads the match it shows every 1.5 s, the others every 10 s in the lobby and every 30 s beside a match, everything after an action, and the events when the board changes. About 180 requests a minute while waiting in a match, from 1,083 after AA8 and 1,791 before it.
- 2026-12-31: AA6 built on jolly-roger `tf-AA6/main` and private-dual-in-the-dark `tf-AA6/main` (which holds AA9 too), reviewed four times, pushed the same day on the human's word. As built: `core/device-link` (the link, the players of a browser, the switch) and `ui/device-link` (the menu's line and the window), shaped by an optional `DEVICE_LINK` of `#app-specific` (`context/device-link.ts`: words, `menu: false`, `adds`, `query`, `busy`, `beforeSwitch`, `storageKey`, or `false` for none). The fragment is read in `src/hooks.client.ts`, before the router, as a push's hand-off is, so a link pasted in an open tab works too, and a link opened where nobody plays needs no reload any more. `openInstead` (`core/ui/overlay`) opens a window in the place of a menu without breaking the back button. Found by the reviews, and fixed: a tab open before anybody played wrote a new player over the one another tab had brought (`adoptStoredPlayer`; the duel had this too), a player on a wallet of their own is asked before a link takes their place and is not taken off it by `comeBack`, a packaged app gives its website's link and not `127.0.0.1`. In the duel: "your player" in the bar, the box at the bottom and `PrivateLink.svelte` are gone, and players with a wallet have the backup and "leave match" in their account panel. A cascade meets `core.ts`, `AcrossPages.svelte` and `navbar.svelte`; the nodes with synced data (`with/sync`) may give their app a `beforeSwitch`, as the duel does.
- 2026-12-31: AA9 pushed (jolly-roger `main` 25e447a0, `with/local-signer` e6f13d7f), reviewed three times. `PUBLIC_AUTO_ACCOUNT` stays the only switch, empty by default (the human: "always driven by an env variable is off by default"). As built: with `playersSignIn: true` in the app's `AUTO_ACCOUNT`, `ensureConnected()` and `connect()` open the ordinary choice, the burner wallet is `PUBLIC_USE_BURNER_WALLET`'s alone, `?burner=false` leaves the gas and approval steps on, and the chain and faucet checks stay (the node check, which was the burner's, does not). `autoAccount.givesAccount` says which kind of app it is, so its mere presence no longer means that players are given an account. A fault fixed with it, for every player with an account of their own: a faucet that refused was never asked again in that page. The refusal is now `error` beside `ready` in the store, the ordinary flow opens, and a later action asks once more, after a pause that doubles from 5 s, or not before the time the faucet itself gave (`retryAfter`). Known limits: on `with/local-signer` a refill refused later (the key had gas and spent it) opens the ordinary dialog but is not said in the store; the memory of a refusal ends with the page. The choice's test runs in Chromium with the unit tests (`players-sign-in.svelte.test.ts`); the whole path (choice, closed, signed in, refused, paid at a later action) was run once on a real build with a throwaway test. Not tried: a real email or social sign-in, a real faucet, a phone.
- 2026-12-31: AA10 pushed and live (private-dual-in-the-dark `main` b29889e3), two full matches played on playnet.
- 2026-12-31: AA11 built, from jolly-roger `main` 50c601d4, on `tf-AA11/*`: jolly-roger `with/local-signer` 953ef20e, `with/embedded-chain` 5ad36a3a, `with/sync` d9a3ab28, `integration` 3b913607, template-commit-reveal `main` c4cd012e, `with/fuzd` a117315b. AA7 goes with it where it was missing. Conflicts at two nodes only: `core.ts` and `AcrossPages.svelte` at `with/local-signer` (both sides kept, `createDeviceLink` takes `builtConnection` as at `main` and in the duel), `.offshoot-divergences` at template-commit-reveal `main` (its side, `context/app.ts` still omitted). Every other merge is git's own, checked with `git show --remerge-diff`.
- The fix in AA11 (template-commit-reveal c4cd012e): `context/index.ts` asks `'lobby' in app` before reading it, as `toasts.ts` does. With the export taken out of the reference game, `players-sign-in.test.ts` fails 7 of 7 without it and passes 7 of 7 with it; `no-lobby.test.ts` holds it.
- Checked in AA11: `verify`, contract tests, tree check and format at the six nodes; the whole e2e at the six; the automatic account's e2e at the four of jolly-roger. At template-commit-reveal `main` and `with/fuzd` two of its seven tests fail for want of a `/demo/` page, as on `main` 13bf5aac before this (the known limit in `one-update.md`). Reviewed, read-only: nothing against it. Not checked: a phone, a real sign-in, a real faucet, Roar & Riposte itself.
- Found by the review of AA11, not changed, and without effect while `PUBLIC_AUTO_ACCOUNT` is empty or the players sign in themselves. To settle before a game made from template-commit-reveal gives its players an account: (1) a private link made at a table leaves out `?game=<address>`, so it opens the world's game (the duel declares a `query` for this); (2) no `busy` is declared, so a player may be switched between a commit and its reveal, which that page then does not send; (3) no `beforeSwitch` is declared there, nor at jolly-roger `with/sync` and `integration`, so what was not synced yet stays in this browser until that player comes back to it (the duel calls `syncNow()`); (4) once links carry the table, one opened while the node does not answer is lost by a reload, since the table's gate comes before the link is taken in.
- At jolly-roger `main`, from the same review: with `playersSignIn` or `?burner=false`, `hooks.client.ts` still takes a private link out of the address bar, and nobody is told that it was not used.
