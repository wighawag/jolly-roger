# Plan: a game declares the modes its offline lobby offers (LM)

Written 2026-12-21 by the session tcr/conquest-seams-5, spawned by conquest/build-spec/conquest-playable-for-a-playtest/19 on the human's word in that session ("Spawn a session in TCR to do it, it can also cascade it"). The policy is `docs/plans/README.md`; this file names only what is its own. Rounds 1 to 4: `conquest-seams.md` to `conquest-seams-4.md`.

**One session, not a relay.** Preview prefix `tf-LM*` (reserved in README.md). **Pushes**: asked for each push with `human_ask` (README, "Pushes", a plan not run as a relay); no rule granted.

## Why

template-commit-reveal's offline lobby (`web/src/lib/game/lobby/lobby.ts`, `LobbyMode`, `modeChoices`) asks "A table or the world?" of every game whose tables play offline, and offers the world only to a game without. conquest has tables and no persistent world yet: its offline world starts a plain table when "world" is chosen, so the question changes nothing and misled the human's playtest (2026-12-20). The ask is conquest's observation `work/notes/observations/upstream-template-commit-reveal-a-game-that-offers-tables-only.md` (on its spec branch `conquest-playable-for-a-playtest`); the task waiting for it is conquest's `the-offline-lobby-offers-a-table-only`.

## The tree measured (2026-12-21)

TCR `main` `55aee997b`, `with/pixi-js` `e24177376`, `with/nft-identity` `b26eadd5f`, `with/fuzd` `6d61065fd`, `with/all` `302b15444`, `with/nft-identity-fuzd` `2b5c6d186`, `with/fuzd-pixi` `6dbcf4aca`, `upstream/with/services` `6484adbac`, `with/services` `8aa876ebf`, `with/all-services` `2e19dbf00`; conquest `origin/main` `2fd48f8b` (up to date with `with/all-services`). Every variant contains `main`. No node lists `lobby.ts`, `offline-lobby.ts` or their tests in `.offshoot-divergences`, conquest included. TCR's main checkout carries an uncommitted `pnpm-lock.yaml`; on the human's "go" (h_X_LTaND_) this plan works in worktrees and never touches it.

## Decisions

1. **The seam is a field of the offline module**, settled with the human (h_X_LTaND_, "go"): a game's `#app-specific/offline` may export `OFFLINE_MODES` (`['table']` or `['world']`), read by `web/src/lib/offline-lobby.ts` off the module as `AI_LEVELS` and `LOCAL_HUMANS_AT_MOST` are, and handed to the lobby as a new optional `LobbyDeps.modes`. Rejected: a field on the game's online `lobby` (`TableLobby`) or on `LobbyTables`, which describe tables and cannot say "the world only".
2. **What the game can play still bounds it**: a table is offered only with `tables`, the lobby's order is kept (a table first), and a declaration that leaves nothing playable is ignored, since a lobby with no mode could start nothing. Absent: today's lobby.
3. **What is offered is not what is restored**: a game already in the browser boots in the mode it was built in, offered or not; reading it as another mode would boot a different game at its records.

## Steps

| step | home | what | done when |
|---|---|---|---|
| LM1 | TCR `main` (web), then the cascade | `LobbyDeps.modes` and `OFFLINE_MODES` (Decisions); unit tests in `lobby.test.ts` (tables only: no question, a table starts; world only; nothing playable left; order; a world restored in a tables-only game, and a table in a world-only one) and `offline-lobby.test.ts` (the wiring); the reference game's `placement/game.ts` lists the export. Cascaded to TCR's eight variants built on `main`, down to `with/all-services` (`upstream/with/services`, jolly-roger's `with/services` as a TCR node, does not contain `main` and is untouched), then into conquest `main` (its AGENTS.md, "Taking an update from the stem"). Other games below TCR take it at their next cascade | check and unit green at TCR `main`; each node's `verify` green on its preview head with `OFFSHOOT_STEM_REFS`; conquest's `pnpm verify` green; every push asked and done; the conquest session told |

## Progress log

- 2026-12-21: LM1 built at `tf-LM1/main` (TCR `9f7450543`, after the reviewer's notes: a restore comment reworded, the mirror restore test, `satisfies` suggested in `placement/game.ts`). Cascaded, every merge clean: `with/pixi-js` `d884915c3`, `with/nft-identity` `ec550a723`, `with/fuzd` `7385766ee`, `with/all` `50a4a0932`, `with/nft-identity-fuzd` `9f4858710`, `with/fuzd-pixi` `03b3dabd7`, `with/services` `384e593bd`, `with/all-services` `df4fb3a34`; each node's `verify` and `offshoot tree check` green with `OFFSHOOT_STEM_REFS` on the preview heads (`test/lib/context/tab-navigation.test.ts` raised a `window is not defined` from the wallet connector's timer under three parallel verifies, at nodes this change does not touch there; green on rerun alone). conquest `tf-LM1/main` `b0fa7c1e` (its `placement/game.ts` dropped again by `apply-omissions`, its lists and lockfile unchanged), `pnpm verify` green.
- 2026-12-21: pushed on the human's "go" (h_36g2Lhe0), every push a fast-forward: TCR `main` 55aee997b..9f7450543 and its eight variants to the heads above, conquest `main` 2fd48f8b..b0fa7c1e, jolly-roger `work` 84cc21a9..6f15cd84; `offshoot tree check` green on every touched node with `OFFSHOOT_STEM_REFS` empty; the conquest session told (m_v8ahoTWX). Preview worktrees and branches removed.
