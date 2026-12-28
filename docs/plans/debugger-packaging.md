# Plan: the Solidity debugger, app packaging and webevm 0.21, to every node (DP)

Written 2026-12-28 by the session templates/cascade-debugger-packaging, for orchestrator:templates-without-hardhat, on the human's "I agree, wait" (one update with everything, after the Sepolia demo). The policy is `docs/plans/README.md`. Preview prefix `tf-DP*`. Not a relay: the pushes are asked. It is PK2 of `native-app.md` too.

**What travels**, from jolly-roger `main` fba481a7 to a354da0f (its pull requests 43, 47 and 48, and PK1): the Solidity debugger (a Debug button in development, `SOLIDITY_DEBUGGER=true` for a build), app packaging (`pnpm app`, `packagedSignIn`, the sign-in page's Copy and Cancel), connect 0.26 and dev-wallet-host 0.5.1; from `with/embedded-chain` down, webevm 0.18 to 0.21 with evm2-wasm 0.3. Left alone: rocketh 0.37.1, `@rocketh/node` 0.33.0, hardhat-deploy 2.9.5 (nothing here needs them), `@rocketh/proxy` (it would move addresses). Hardhat stays.

**Added by this cascade**

- jolly-roger `main`: one README sentence ("This branch stops at a connected wallet" was false at every branch below), and `packaged-app.ts`: a placeholder (`example.com`, `localhost`) is no website, so the app has its own accounts and the console says to set `canonicalURL`.
- **The services in a packaged app**, on the human's "re notification we should fix 1.": `with/push-notifications` has `core/connection/app-origin.ts`, the one answer to who the app is for a service (the website's origin in a packaged app, the page's otherwise), and a test that finds any other use of the page's origin in `src/lib` and `src/routes` (a use that means the page says "the page's own" on its line). A packaged app has no push (no service worker, no Web Push in a WebView): the lines say so and send the player to the website, and the menu's list of places is not shown. `with/messaging`: the room and the messages are the website's; an app packaged with no website says why it has none.
- `with/embedded-chain`: `website` reaches a world's connection too (`embedded/world.ts`, `remote.ts`), or a hosted sign-in to a world inside a packaged app would open a popup a WebView does not have; `test/lib/core/connection/packaged-app-worlds.test.ts` holds it, the source included.
- `with/embedded-chain`: `offline-node-host.ts` gives the debugger its traces in development and in a build made with `SOLIDITY_DEBUGGER=true` (found by the review: the button showed in an offline world of such a build, and led to an error).

## Measured

- **Saved chains open.** A chain saved in Chromium by the current build (webevm 0.18) opens in the new one in the same profile, with the same block hash, mines, and survives a reload: `with/embedded-chain`, infinite-gambit, reveal-or-die.
- **Addresses did not move.** jolly-roger's GreetingsRegistry proxy is still 0xD70aDc5f; bomber-world's LAN deploy is byte for byte the same transactions.
- **Lockfiles**: at all 29 nodes only the packages above and their own dependencies moved.
- **The debugger in a game** (infinite-gambit, dev server): `advanceCycle` refused, shown at `CommitReveal.sol:816` through six calls, no variables since its build is optimised. In its offline world the node answers a trace too.
- **A plain build has nothing of the debugger**: no page, no WebAssembly, no sources route. The offline world's code holds the sources of the public proxy contracts inside `@rocketh/proxy`'s artifacts, as it did before.
- **Sign-in views**: no game has its own, all use core's `Popup.svelte`, so all have Copy and Cancel. conquest has its own chooser, wallet picker, confirm and signature views, and keeps core's popup.
- **A packaged app and the services**: a build of `with/services` behind a stand-in for the shell, in Chromium, registered at a local missiv as `game.example` (a burner wallet), wrote in the room `@game.example`, and a page served as `https://game.example` read it. Before, both services were refused in the page, and the room was the one of `127.0.0.1:<port>`. No game gives a service its origin. Live, for `Origin: http://127.0.0.1:20001`: missiv.etherplay.io and push.etherplay.io answer any origin; triggers.etherplay.io does not allow it, which would have to change on that server if a packaged app ever gets push.
- **`idb-keyval`** found late by Vite on a fresh dev server was not reproduced (0 failures of 5 with an empty cache, jolly-roger `main`, Hardhat): no `optimizeDeps` added.

## To do later, not done here

- `canonicalURL` is still a placeholder at reveal-or-die (`https://example.com`), voxlings, duel-in-the-dark, the templates and `demo` (`http://localhost:8080`): the human sets it when an app is packaged.
- **Addresses a packaged app hands out as `http://127.0.0.1:<port>`**: "Open in Wallet App" and "Copy URL" (`core/connection/NoWalletFlow.svelte`) at every node; a table's invite link (`GameHud.svelte`) at template-commit-reveal's nodes but `upstream/with/services`, reveal-or-die, bomber-world, stratagems and infinite-gambit; voxlings' invites and shared cards (`invite.ts`, `share.ts`, `page-offers.ts`); bleeps' "share" in the editor. They need the website's origin with the same path.
- Small texts of the services in a packaged app: `NotifyMe.svelte` says "This browser" where the app has no website; `places.ts`, `context/app.ts` and `README.push-notifications.md` do not say yet that the list of places is absent there.
- `README.md`, "Debugging a Failed Transaction", says the `default` profile has no optimizer: false at voxlings and duel-in-the-dark. `contracts:deploy:debug` gives no variables where `default` is optimised (stratagems, bleeps, infinite-gambit, voxlings, duel-in-the-dark), and at stratagems it does not export the addresses to the web app.
- `dev/README.md` ("One thing still asks the dev node directly") and the README's "asked by its URL" do not know the debugger's second way in (a world is asked through its provider). infinite-gambit's `README.template.md` is behind.
- A build made with `NODE_ENV=development` carries the trace engine (not the page) in the offline world's Worker.
- Test races that load brings out, on `origin` as well: `demo.e2e.ts:48` (the payer's picker opens after `authoriseBrowser` stopped looking: 6 of 12 on `origin`, 7 of 12 here, under the same load), `tab-navigation.test.ts` (wallet-connector's 100 ms timer after `window` is gone), a 5 s timeout in bomber-world's `game-surface-chrome.test.ts`.
- A LAN build of a clean checkout needs `?lfs=1` where the art is in git LFS (bomber-world): without it nix reads the pointers.

## Steps

| step | nodes | what |
|---|---|---|
| DP1 | jolly-roger's ten nodes below `main`, template-commit-reveal's ten, template-zk-game, bleeps, mandalas, reveal-or-die, bomber-world, stratagems, infinite-gambit, voxlings, duel-in-the-dark (`tf-DP1/*`) | merges; webevm at `with/embedded-chain`; the LAN hash at the four LAN leaves |

## Progress log

- 2026-12-28: built and reviewed. Conflicts were version lines, lockfiles, `core.ts` and `remote.ts` (both sides kept), `.prettierignore`, README tables, and reveal-or-die's `vite.config.ts` (the `define` placed by hand). Each node's `verify`, contract tests, tree check and format green, but voxlings' format (six files of its own, the same on `origin`). `nix build #lan` green at the four LAN leaves. The whole e2e green at all 29: jolly-roger `website` 88, `with/local-signer` 95, `with/hosted-account` 98, `with/embedded-chain` 90, `with/sync` 95, `with/push-notifications` 102, `with/messaging` 108, `integration` 99, `with/services` 119, `demo` 119; template-commit-reveal `main`, `with/pixi-js`, `with/nft-identity`, `with/all` 91 each, `with/fuzd`, `with/nft-identity-fuzd`, `with/fuzd-pixi` 98 each, `upstream/with/services` 119, `with/services` 104, `with/all-services` 106; template-zk-game 76, bleeps 69, mandalas 48, reveal-or-die 87, bomber-world 90, stratagems 93, infinite-gambit 102, voxlings 87, duel-in-the-dark 76. Three runs beside the LAN builds were red and green when run again (the races above). Once, voxlings' `CarerNFT transfers like any ERC-721` failed under load, and 18 later runs did not.
- Later the same day the services' part was added and reviewed twice, and every node verified again on its final head; the whole e2e was run again at `with/push-notifications` 102, `with/messaging` 108, `with/services` 119, `demo` 119, `with/hosted-account` 98, template-commit-reveal's `upstream/with/services` 119, `with/services` 104 and `with/all-services` 106, and reveal-or-die 87, and the four LAN packages built again. The other nodes only took the few lines of `packaged-app.ts` after their e2e.
- Not run: the MetaMask suite, a sign-in against the live wallet host, a hosted (email) sign-in in the packaged trial, a packaged app on a device, a live deploy.
- gojiras-riposte takes it itself: the merge was tried on f7b6c2d12, one version line to keep both sides of (`sharp` and `solidity-debug-wasm`); its web check is red on its own `origin` (`riposte/context.ts:111`).
