# Plan: the tree on rocketh 0.31 (RK)

Written 2026-12-24 by the session jolly-roger/rocketh-0.31, on the human's "well no I meant wait for removing hardhat, but update to 0.31, yes let's do that". The policy is `docs/plans/README.md`. Preview prefix `tf-RK*`. Not a relay: every push is asked with `human_ask`, exact refs `old..new`.

**What travels**: rocketh 0.29.2 to 0.31.0, with hardhat-deploy 2.8.1, `@rocketh/node` 0.28.0, export 0.24.2, doc 0.19.40, verifier 0.20.5, deploy 0.22.10, proxy 0.22.5, read-execute 0.23.6, viem 0.20.10, router 0.21.5, and `@rocketh/web` 0.20.5 from `with/embedded-chain` down. With it, on the human's word, webevm 0.11 to 0.13 wherever the chain in the tab is. `@rocketh/signer` and `signerProtocols: {privateKey}` go, since rocketh signs for a private key itself. Hardhat stays the compiler, the test runner and the local node.

## Measured (2026-12-24, previews of `main` and `with/embedded-chain`, nothing pushed)

- `main`: web check, unit tests, contracts types and the 25 contract tests are green with only the versions and the signer changed. No source needed anything else.
- `with/embedded-chain`: `offline-demo.e2e.ts` 4 of 4, so the in-tab deploy signs its `privateKey:` accounts without `@rocketh/signer`. Its web build grows by 12 KB gzipped of JavaScript (1,199 to 1,211 KB over all chunks); the offline worker does not change.
- **Bytecode**: the artifacts shipped by `@rocketh/proxy` and `@rocketh/router` are byte-identical between the versions. A contract that imports a `.sol` of `@rocketh/proxy` (GreetingsRegistry does) compiles to the same code but another metadata hash, because Hardhat writes the package version in the source path (`npm/@rocketh/proxy@0.22.5/`). Every bump of that package does this.
  - On existing records nothing is redeployed: deployed on a local node with the old versions, then deployed again with the new ones, the run says `reusing` and the records do not change (rocketh compares without the metadata).
  - A NEW deterministic deployment gets another address for such an implementation and for its proxy. It concerns the repositories whose contracts import it: jolly-roger, template-zk-game, reveal-or-die, bomber-world, duel-in-the-dark, so a LAN box that takes the new build of bomber-world or duel-in-the-dark starts on new contracts.
- **Forks**: `fork:deploy` works as before against anvil posing as Sepolia, and leaves the live nonce as it was. Hardhat's in-process fork confirms itself, so the new refusal does not fire. (`fork:deploy localhost` against a Hardhat node fails the same before and after.)

## Decisions

By the human's answers (h_21gBs8j0, h_EJYBszly, 2026-12-24): "1c", "3 I agree but we should move to 0.13 anyway, we just keep the hardhat-deploy helpers", "Ok I see yes keep".

1. **Scope: everything**, `demo`, `website`, the games, bleeps, mandalas and voxlings included. conquest takes it by itself; rocketh-playground is not built on jolly-roger and has its own update.
2. **Live accounts stay `MNEMONIC_<network>`**, no `localAccounts`. Measured with `sepolia` declared as in template-ethereum-contracts: `MNEMONIC_sepolia=SECRET`, which README.md documents, is then read as the phrase itself and refused, and the `MNEMONIC` fallback no longer applies to that network. The encrypted keystore is already reachable through `SECRET`. The human wonders whether rocketh should support `SECRET`: passed to the rocketh session.
3. **webevm 0.13 is taken, rocketh's in-process chain is not.** `createInProcessChain` would need `webevm`, `@webevm/devnode` and `evm2-wasm` in `contracts/`, `contracts/utils/in-process-chain.ts` and `contracts/scripts/deploy-ephemeral.ts` rewritten, and a `gas` on the calls whose revert a test names (without one the call is refused at estimation, undecoded). The contract tests would still use Hardhat's network helpers. It belongs with the removal of Hardhat.

## webevm 0.13

- A state dumped by 0.11 loads in 0.13 with the same head, block hash and balance (checked in Node, with an empty chain of three blocks).
- The default engine is faster (a call of 65,535 loops five times: 280 ms to 158 ms) and heavier: the offline worker goes from 149 to 167 KB gzipped, all JavaScript of `with/embedded-chain` from 1,199 to 1,247 KB, 12 KB of it from rocketh.
- 0.12.1 and later pin `@ethereumjs` (`~`), so a fresh resolve no longer takes a version webevm does not run on, as 0.11's range did.

## Steps

| step | nodes | what |
|---|---|---|
| RK1 | jolly-roger's eleven nodes (`tf-RK1/*`) | the change at `main`; webevm, `@rocketh/web` and the comment on the signer in `web/src/lib/embedded/deploy.ts` at `with/embedded-chain`; merged down |
| RK2 | template-commit-reveal's ten nodes, template-zk-game, bleeps, mandalas, reveal-or-die, bomber-world, stratagems, infinite-gambit, duel-in-the-dark, voxlings (`tf-RK2/*`) | merges; the signer dropped from each `rocketh/config.ts`; the LAN hash at the four LAN leaves |

## Progress log

- 2026-12-24: measured, written, decided. Built on previews: 30 nodes, each carrying only the versions, the signer's removal, the lockfile, that comment (and those the review asked for, below), and the LAN hash. No list changed. Each node's `verify`, contract tests and tree check green (template-commit-reveal `with/nft-identity` timed out once on `world.test.ts` with other suites running, green alone).
- e2e: jolly-roger `with/services` whole suite, 117 of 117 on its third run and on `origin`'s one run; the first two runs lost one test each, a different one (`hosted-signin`, then a connect button that moved in `messaging`), and each passed in the other runs. Offline suites green at jolly-roger `with/embedded-chain`, `integration`, `with/services`, `demo`, template-commit-reveal `main` and `with/all-services`, reveal-or-die, bomber-world, stratagems, infinite-gambit, voxlings.
- `nix build .#lan` green at the four LAN leaves, so the guard recording works with rocketh 0.31. stratagems' own `fork:deploy sepolia`, against anvil posing as Sepolia, gives the same transactions as before.
- 2026-12-24, reviewed by a subagent: no runtime defect. It loaded real worlds saved by webevm 0.11.0 (deployed contracts, up to 304 blocks, and template-commit-reveal's 22 blocks and 23 records) in 0.13: identical, nothing redeployed. Fixed on its findings: webevm since 0.11.1 writes no genesis before a first block, so the test of the never-mined chain (`web/test/lib/offline-world.test.ts`) no longer tested its guard; it now saves that genesis itself, and fails with the guard removed. Comments that said webevm writes block 0 at once, that the config registers the `privateKey:` protocol, or gave webevm's old size, corrected at each home. Refuted: stratagems' `fork:deploy` is not refused by 0.31, because with `HARDHAT_FORK` hardhat-deploy always connects to the in-process `fork` network, whatever `--network` says (run against a plain anvil: it works and sends that node no transaction).
- The two e2e tests lost in the first runs are probably timing, not proven: their logs were overwritten. A run of both repeated ten times failed `hosted-signin` nine times out of ten on `origin` and on the preview alike, because that test cannot be repeated on one chain, so it says nothing about how often it flakes; the messaging one passed 10 of 10 on both.
- After the fixes, every touched node's verify, contract tests and tree check green again, and the offline e2e at jolly-roger `with/embedded-chain` and `demo`, template-commit-reveal `main` and `with/all-services`, reveal-or-die, bomber-world, stratagems, infinite-gambit and voxlings. No lockfile changed, so the LAN hashes stand.
- 2026-12-24, pushed on the human's "Push all" (h_51IcxE0T), every push a fast-forward: jolly-roger `demo` 12cacd7b, `integration` 287b1681, `main` f95570ab, `website` 0cf7178c, `with/embedded-chain` 8e9e2173, `with/hosted-account` 73cac1f2, `with/local-signer` de9cd641, `with/messaging` 86885f85, `with/push-notifications` 6260e267, `with/services` 0b25a000, `with/sync` 259aec5e; template-commit-reveal `main` d7e30d8e, `upstream/with/services` 4e578819, `with/all` 53c1024a, `with/all-services` 5e71817b, `with/fuzd` a34bd381, `with/fuzd-pixi` 36816f2b, `with/nft-identity` c4ccb95c, `with/nft-identity-fuzd` 94c43e9f, `with/pixi-js` 7c995617, `with/services` 8ec9b951; template-zk-game `main` 4c940c8c; bleeps `main` e4bac4c3; mandalas `main` b9c61ea0; reveal-or-die `main` 3e261c36; bomber-world `main` abea42d7; stratagems `main` 146182e2; infinite-gambit `main` ac74c19d; duel-in-the-dark `main` d9472206; voxlings `main` bccf72d0. The tree check against the pushed stems is green at all 30. CI green, but at bomber-world and voxlings, whose private repositories GitHub starts no job for (see `wide-cascade.md`). Previews removed. conquest takes template-commit-reveal `with/all-services` by its own cascade.
