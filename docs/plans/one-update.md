# Plan: one update of every project (UP)

Written 2026-12-31 by the session templates-without-hardhat/next-update, on the human's "Go" to one update of all their projects. The policy is `docs/plans/README.md`. Preview prefix `tf-UP*`, one session, not a relay: every push is asked.

## What goes in, and where it lands

| piece | home | state at the start |
|---|---|---|
| unit tests leave a dev server's settings alone (AA0) | template-svelte `main` | pushed |
| the tools' dependencies refreshed, and the override for postcss-selector-parser | template-svelte `main`, template-svelte-tailwind `main` | built here; the refresh runs at every node, a lockfile does not merge |
| the override for ws | jolly-roger `main` | built here |
| not found yet, funds just given, a node that refuses the first block (NF1, NF2) | jolly-roger `main`, template-commit-reveal `main` | pushed |
| the automatic account (AA1, AA2), its setting empty everywhere | jolly-roger `main`, `with/local-signer` | pushed |
| blocks on demand (OB1, OB2) | jolly-roger `main`, template-commit-reveal `main` | pushed |
| push notifications in a packaged Android app | jolly-roger `main`, `with/push-notifications`, `with/messaging`, `demo` | pushed but for `demo` (`android-push/demo`) |
| reth's "EVM error: OutOfFunds" is a want of funds | jolly-roger `main` | built here |
| etherfold browser 0.16, graphql 0.2.6, processor-entities 0.6.2, its command line 0.13.4, triggers 0.6 (platform-nodejs-triggers 0.4) | jolly-roger `main`, `with/push-notifications` | built here |
| synqable 0.5, and leaving the page asks nothing for a change only not sent yet | jolly-roger `main`, `with/local-signer`; `ACCOUNT_SYNC` of `#app-specific` at `with/sync` | built here |
| pagurus' command line 0.3.1 | jolly-roger `main` | built here |
| a phone's Bedtime mode (README) | jolly-roger `with/push-notifications` | `android-push/docs` |
| `"public": true` out of vercel.json | reveal-or-die, bomber-world | built here |

conquest and gojiras-riposte take it by themselves. The public duel-in-the-dark is obsolete (the human, 2026-12-31) and is left as it is: private-dual-in-the-dark takes its place in the tree. conquest-demo is obsolete too (the human, 2026-12-31). Both are out of the tree.

## Decisions

1. **An app turns the question back on with `ACCOUNT_SYNC = {askBeforeLeaving: true}`** in its `#app-specific` module, read as `TOASTS` is. A service's options are laid over `DEFAULT_SYNC_OPTIONS` one by one, so that one word is enough.
2. **etherfold's processor-entities and command line move with its browser package**, or two versions of `@etherfold/core` are installed.
3. **A game's own reader of an operation's state follows "not found yet"**: bleeps' and mandalas' views read `NotFound` as over, so a Bleep or a Mandala just bought left the page while a node had not heard of it.

## Nodes and the heads they start from

| node | head |
|---|---|
| bleeps `main` | c7bf4352 |
| bomber-world `main` | 5b6f049b |
| private-dual-in-the-dark `main` | c9def426 |
| infinite-gambit `main` | 1ed45767 |
| jolly-roger `demo` | 682968b0 |
| jolly-roger `integration` | 09438b2f |
| jolly-roger `main` | 05c109aa |
| jolly-roger `website` | c1fdc791 |
| jolly-roger `with/embedded-chain` | d45b5fef |
| jolly-roger `with/hosted-account` | fea8a4c2 |
| jolly-roger `with/local-signer` | c1fbb1fb |
| jolly-roger `with/messaging` | 7c8f6540 |
| jolly-roger `with/push-notifications` | cc38bc67 |
| jolly-roger `with/services` | 3cce5d07 |
| jolly-roger `with/sync` | d71fc4b2 |
| mandalas `main` | 7176044f |
| reveal-or-die `main` | ebc4d79b |
| stratagems `main` | eff29a65 |
| template-commit-reveal `main` | 5b2fcef0 |
| template-commit-reveal `upstream/with/services` | 1376c2b9 |
| template-commit-reveal `with/all` | 0f772bd3 |
| template-commit-reveal `with/all-services` | 877b3934 |
| template-commit-reveal `with/fuzd` | bb0835c8 |
| template-commit-reveal `with/fuzd-pixi` | 32693c2e |
| template-commit-reveal `with/nft-identity` | 3a2fb5ea |
| template-commit-reveal `with/nft-identity-fuzd` | eda206f1 |
| template-commit-reveal `with/pixi-js` | fdf1a4d8 |
| template-commit-reveal `with/services` | 49dbe13c |
| template-svelte `main` | 085f3210 |
| template-svelte-docs `main` | d6cb2047 |
| template-svelte-shadcn `main` | d7ddf422 |
| template-svelte-tailwind `main` | f4b5d1e7 |
| template-svelte-tailwind-blog `main` | c3d1161d |
| template-zk-game `main` | fa5a6214 |
| voxlings `main` | 237ec413 |

## Progress log

- 2026-12-31: previews `tf-UP1/*` merged at the 35 nodes. Conflicts: `AcrossPages.svelte` where messaging is (both sides), `playwright.config.ts` at `with/fuzd`, bleeps and mandalas (their own, with the automatic account's project), `contracts/rocketh/config.ts` at voxlings, stratagems and infinite-gambit (their own, with the note on blocks on demand where it stands), the overrides at bleeps and mandalas (the template's wording). The template's test of the automatic account's refusal named chain 1, which mandalas is built for: it names a chain nobody is built for now.
- 2026-12-31, checked, not pushed. `verify`, contract tests, tree check and format green at the 35 final heads, but the format of voxlings (files of its own, untouched here). The five LAN packages built, their hashes recomputed. The whole e2e green at the 30 nodes that have one, the automatic account's at jolly-roger `main` and `with/local-signer`. Runs while three verifies, the LAN builds and an emulator worked beside them failed on time limits, and passed alone.
- bleeps' suite is not steady, before this update as after it. Its cause: the dev node answers one request at a time, and something, most likely bleeps' drawings rendered on chain (not traced), holds it for 4 to 6 seconds just as the first suites start (measured, up to 27 s later in the run), where a wallet is given 5 seconds to answer. The app then says "Your wallet is not responding", as it should, and the suites do not press "Try again". Run alone, 4 of 11 runs failed with the update and 4 of 11 without it. Held for 5.8 seconds on purpose, the account panel's test ends the same way in both. Not the template's code.
- The demo's app on an Android 17 emulator, against a local stack: a direct message and a greeting arrive with the app closed, a tap opens the page, off is off. Every game looked at 320, 390 and 1280 px, and an offline table started in the five that have one.
- Reviewed three times, read-only. Found and fixed: bleeps' etherfold command line left behind, which brought a second core; two of the template's new e2e cases not in infinite-gambit's own suite.

## Left

- `settleConnectFlow` of `account-panel.e2e.ts`, and the stalling wallet's helper, could answer "Try again" once: bleeps' suite would be steadier.
- `auto-account.e2e.ts` opens `/demo/`: two of its tests cannot pass in a game without that page.
- An app that declares `averageBlockTimeMs: 1_000` for playnet asks after its transactions every second until twelve blocks have passed, up to an hour on a quiet chain. A `finality` of its own would end it sooner.
- An app whose board is indexed knows why the index stopped (`status.error`), and stratagems' players are not told.
- At 320 px the warning that the node does not answer pushes its "Connect Wallet" button to the edge, and bomber-world's welcome cuts its "Skip" button. Neither is changed by this update.
- The dev stack's trigger service (`web/notifier/serve.ts`) does not list a packaged app's page (`pageOrigins`), so a packaged app built against it gets no greetings.
- 2026-12-31, pushed on the human's "Yes, push all 37" (h_JbL25GLG), every push a fast-forward, stems first, then what publishes, then this branch. The heads, from the list approved: jolly-roger `main` a1f4de3e, `website` a9926ed1, `demo` 88308dbd, `with/services` 6e12b014; template-commit-reveal `main` 2557943e, `with/all-services` 1d38267e; template-svelte bb025ac0, template-zk-game d0d2e15f, bleeps `main` and `demo` 2a66cc2c, mandalas 306da32b, reveal-or-die f0a25bcc, bomber-world 9bc99e48, stratagems e76b64c2, infinite-gambit e7f31e33, voxlings 61cb3c6b, private-dual-in-the-dark de7836a9, and the other branches of the two templates. CI green but where no job is started (billing: bomber-world, voxlings). The tree check against the pushed stems is green. Seen live: demo.etherplay.io, demo.jolly-roger.eth, bleeps.art, demo.bleeps.art, infinite-gambit.netlify.app, the IPFS builds of the website and of mandalas, stratagems' documentation.

## UP3: a table just created asks nothing when it opens

Found by conquest on playnet, with this update in: the lobby (template-commit-reveal `main`) leaves for a table as soon as it is there, while the record of its transaction is still being written to the account's data, and the browser asks "leave this page?". `createTablesLobby` now says `Created` once that data is saved, or after five seconds at the most. A page changes nothing: it listens to `Created` as before. Another table created meanwhile wins, as before.

- Checked: a browser test whose one save lasts until the table opens fails ten times of ten without the fix, and passes ten of ten with it. Four unit tests, one of which fails without the guard for a second creation.
- Reviewed, read-only: the first version of the browser test could fail with the fix in place, and `flush`'s own limit does not end a save that never settles. Both changed.
- Other changes not saved yet still make the browser ask, as they should.
- Cascaded to template-commit-reveal's variants, reveal-or-die, bomber-world, stratagems, infinite-gambit and voxlings: `lobby/table.ts` is the same in all of them. `verify`, contract tests and tree check green at the 14 nodes. The whole e2e at template-commit-reveal `main`, reveal-or-die, bomber-world, stratagems and infinite-gambit; at `with/all-services` every test passed, but not in one run. The other seven variants' and voxlings' e2e were not run.
- The e2e's connect helper clicks its button without a limit (`connectWalletDevMode`, jolly-roger's `web/e2e/fixtures/test.ts`): when the page goes on by itself meanwhile, the test waits thirty seconds and fails. Seen on a loaded machine, with and without this change.
- 2026-12-31: pushed on the human's yes (h_GgWMkYaT), each a fast-forward: template-commit-reveal `main` 13bf5aac, `with/all-services` 581f63d3 and its other seven variants, reveal-or-die 8110c5e0, bomber-world 73d01859, stratagems 6ae12726, infinite-gambit 6d05b009, voxlings d0548d6f. CI green but at bomber-world and voxlings (billing).
