# Plan: a public address behind which some servers are a block behind (LN)

Written 2027-01-01 by the session template-tree/lagging-nodes, on the human's "go" to the plan orchestrator:templates-without-hardhat explained to them: build it as pull requests and previews, and ask before anything is merged, released or pushed. The policy is `docs/plans/README.md`. Preview prefix `tf-LN*`. Items of `~/dev/github/wighawag/TODO`: etherfold-stops-on-lagging-node (done), receipt-not-found-on-lagging-node, new-table-on-a-lagging-node, next-template-update.

## Steps

| step | what | state |
|---|---|---|
| LN0 | etherfold: a node that lags stops nothing (its ADR-0102, pull request 308) | released 2027-01-01 on the human's "Yes, merge and release" (h_xuc9LlnH): core 0.13.3, browser 0.16.1, processor-entities 0.6.3, server 0.5.7, command line 0.13.5 |
| LN1 | jolly-roger `main`: viem ^2.58.18 with a test of late receipts, a stopped index started again three times and then told by a bar, the lagging node as an e2e fixture with its suite | done 2027-01-02 |
| LN2 | template-commit-reveal `main`: nothing at a table's address is asked again for a block and a half (five seconds at least) before "not a table" (`web/src/lib/game/lobby/not-seen-yet.ts`), and the page says it is still looking | done 2027-01-02 |
| LN3 | the cascade, as previews `tf-LN3/<branch>`, down both template repositories, `demo` and `website` included | done 2027-01-02 |
| LN4 | ONE update of everything (`one-update.md` and `gas-limits.md` are the method and the known failures): nine projects, previews `tf-LN4/main`, "Play as guest" off everywhere | done 2027-01-02 |
| LN5 | etherplay-01: a pull request in etherplay-boxes and commands for the human, as its pull requests 1 and 2 | pull request 3 merged 2027-01-02, its converge is the human's |

conquest and gojiras-riposte take it themselves (conquest/online-reveals knows of the release).

## What is known

- **viem is ^2.58.18 and not ^2.58.19**: the fix is in 2.57.17, and 2.58.19 was published 2027-01-01 00:11 UTC, so pnpm's one-day rule refused it that day, and `pnpm install --no-frozen-lockfile` quietly adds an exclusion to `pnpm-workspace.yaml` instead of failing. Look at that file after each install. The changelog between 2.55.19 and 2.58.18 was read: nothing else touches us that the suites do not hold (`EIP1193ProviderRpcError` is now named `ProviderRpcError`, a receipt's `blockTimestamp` is a bigint, `prepareTransactionRequest` asks for the nonce, block and fee at once). rocketh, `@rocketh/viem`, hardhat-viem, the burner wallet and the tracker take viem as a peer, so one version is in the lockfile, contracts included.
- **etherfold's packages move together** (`browser` ^0.16.1, `processor-entities` ^0.6.3, the command line 0.13.5 where a repository has it), or two cores are installed.
- **The bar** (`web/src/lib/ui/index-stopped`, in `CHROME` of `web/src/lib/ui/chrome.ts`) is fed by a store of the tab (`web/src/lib/indexer/stopped.ts`), so an app on `createIndexed` changes nothing. A surface without the app's chrome (`NO_CHROME`, games' boards) does not show it: LN4 has to look at each game and tell its player on the board where the board reads the index (`status.error`, whose message is now safe to show, or `indexStopped`).
- **The lagging node's fixture** (`web/e2e/fixtures/lagging-node.ts`) pins what the node behind has (`sees`), because the e2e node mines on a timer and "one behind" alone may be further than the page had seen: written without it, the test passed on the broken core. Its suite sends from the node's account 18 and claims no burner account (all of them are claimed further down).
- Checked at LN1: `verify` and format green, the whole e2e 90 of 90, 96 greetings sent through the page with one request in three answered late, none said failed. Several pages writing in one block can run out of gas for real (the demo contract's estimate is tight): that is not the node.
- **The server**: lag alone never hurt `etherfold run` (0 of 40 random runs), lag with a reorg to a shorter chain left what answers reads stopped or short (23 of 60 with restarts and new processors, none now). After its deploy, look that the fold moves: a server stopped within seconds of its node answering a lower head twice may stay where it is, and a new fold over the stored stream (an upload) replaces it (ADR-0102).

- **What counts as "nothing there" at a table's address**: no code, or a roster read that a node without the code answers with nothing (viem's `ContractFunctionZeroDataError`), since the two reads may reach two nodes. Another contract, or a clone never opened, is refused at once: a factory clones and opens in one transaction. A wrong link with nothing at it is told after 18 seconds on Ethereum, five on a fast chain. The offline tables call `resolveTable` themselves and wait for nothing. The table's own store stays loading, and the lobby keeps its list, on the same answer.
- **An index that is started again** publishes its progress without the failure and as `loading`: etherfold makes the phase `refused` together with it, and stratagems would have told its player to reload while the page was repairing itself.
- **Who reads an index**: stratagems alone among the projects below, on pages that carry the app's bars, and its own board says it too. The offline world's page has a bar list of its own (`web/src/lib/offline-chrome.ts`, template-commit-reveal `main`), which carries the index's bar now. bomber-world's offline page has none, and reads no index.
- **The lagging suites with `--repeat-each`** need `--workers 1`: the copies share one account, whose one message they would overwrite.
- **A suite that is killed** leaves its faucet, node and servers on its slot's ports; the next run on that slot then says something already answers.
- **voxlings** keeps its turn in the page and not in the app's context, so the framework cannot see a reveal still owed. Before it gives players an account it has to declare a `DEVICE_LINK` with its own `busy`; its omission of `web/test/lib/game/device-link.test.ts` says so.

## Checked

- Before and after, in a browser: the index whose head goes back stops 3 times of 3 with etherfold's old core although the page starts it again, and never in 12 with the new one; a new table asked of nodes a block behind is "not a table" 3 times of 3 before, and opens 12 times of 12 after. 20 tables created with one answer in three late: all opened.
- `verify`, contract tests, format and the tree check at the 30 heads. Red as before this update: voxlings' contract test types (13) and format, private-dual-in-the-dark's templint (a fixed port in `scripts/playtest-match.mjs`).
- The four LAN packages built, their hashes recomputed.
- The whole e2e at every node that has one, and every project looked at 320, 390 and 1280 px. What is cut on a narrow screen was so before (the TODO item small-screen-cuts).
- Reviewed four times, read-only.
- etherplay-01's services rehearsed: 0.13.0 folds both apps from Sepolia, and 0.13.5 opens the same database, serves the same generation and follows the chain.

## Progress log

- 2027-01-01: LN0 released, LN1 built.
- 2027-01-02: LN1 reviewed, LN2 to LN4 built, LN5's branch made.
- 2027-01-02: pushed on the human's "Yes, push all 32 and merge the server update" (h_sWrD23KN), each a fast-forward: jolly-roger `main` 0afc73cd, `with/services` 6b6efded, `demo` 525c6753, `website` f5ed07e3; template-commit-reveal `main` c3d48eb6, `with/all-services` ab8b4cf6; template-zk-game d3f18496, private-dual-in-the-dark 9488264c, bleeps `main` and `demo` 340532df, mandalas bb7250c3, reveal-or-die d10d1a6b, bomber-world 9a967176, stratagems 827f42ac, infinite-gambit a2bbd613, voxlings 79642e89, and the other branches of the two templates; etherplay-boxes c32b639. The tree check against the pushed stems is green, and CI too but for voxlings (format) and private-dual-in-the-dark (templint), red before. Seen live at the new versions: demo.etherplay.io, demo.jolly-roger.eth, bleeps.art, demo.bleeps.art, infinite-gambit.netlify.app.
