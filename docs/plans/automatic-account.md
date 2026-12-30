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

**AA5 sets a constraint on AA1 and AA2**: the gas and approval steps must work for an account the player signed in with, not only for an automatic one.

## AA0: the settings bug

Measured on 2026-12-30 in the duel. SvelteKit writes the public settings to `web/.svelte-kit/generated/dev/env`, and Vitest writes the same files as the dev server. Tests run without a mode, so they empty every setting that comes from a mode's file, and the running page changes under the developer: a playnet page went from guest play to asking for a wallet. `pnpm check` does not do it.

The fix: a folder of its own for Vitest, `outDir` in `web/kit.config.ts` when `VITEST` is set. SvelteKit also points the tsconfig ours extends at the last `outDir` that ran, so `web/tsconfig.json` says its `rootDirs` itself. `web/test/dev-server-files.test.ts` holds both.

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
