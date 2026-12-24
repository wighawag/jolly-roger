# Plan: the tree on rocketh 0.31 (RK)

Written 2026-12-24 by the session jolly-roger/rocketh-0.31, on the human's "well no I meant wait for removing hardhat, but update to 0.31, yes let's do that". The policy is `docs/plans/README.md`. Preview prefix `tf-RK*`. Not a relay: every push is asked with `human_ask`, exact refs `old..new`.

**What travels**: rocketh 0.29.2 to 0.31.0, with hardhat-deploy 2.8.1, `@rocketh/node` 0.28.0, export 0.24.2, doc 0.19.40, verifier 0.20.5, deploy 0.22.10, proxy 0.22.5, read-execute 0.23.6, viem 0.20.10, router 0.21.5, and `@rocketh/web` 0.20.5 from `with/embedded-chain` down. `@rocketh/signer` and `signerProtocols: {privateKey}` go, since rocketh signs for a private key itself. Hardhat stays the compiler, the test runner and the local node.

## Measured (2026-12-24, previews of `main` and `with/embedded-chain`, nothing pushed)

- `main`: web check, unit tests, contracts types and the 25 contract tests are green with only the versions and the signer changed. No source needed anything else.
- `with/embedded-chain`: `offline-demo.e2e.ts` 4 of 4, so the in-tab deploy signs its `privateKey:` accounts without `@rocketh/signer`. Its web build grows by 12 KB gzipped of JavaScript (1,199 to 1,211 KB over all chunks); the offline worker does not change. Its only red unit test is the tree check, for want of `main`'s preview merged into it.
- **Bytecode**: the artifacts shipped by `@rocketh/proxy` and `@rocketh/router` are byte-identical between the versions. A contract that imports a `.sol` of `@rocketh/proxy` (GreetingsRegistry does) compiles to the same code but another metadata hash, because Hardhat writes the package version in the source path (`npm/@rocketh/proxy@0.22.5/`). Every bump of that package does this.
  - On existing records nothing is redeployed: deployed on a local node with the old versions, then deployed again with the new ones, the run says `reusing` and the records do not change (rocketh compares without the metadata).
  - A NEW deterministic deployment gets another address for such an implementation and for its proxy. It concerns the repositories whose contracts import it: jolly-roger, template-zk-game, reveal-or-die, bomber-world, duel-in-the-dark, so a LAN box that takes the new build of bomber-world or duel-in-the-dark starts on new contracts.
- **Forks**: `fork:deploy` works as before against anvil posing as Sepolia, and leaves the live nonce as it was. Hardhat's in-process fork confirms itself, so the new refusal does not fire. (`fork:deploy localhost` against a Hardhat node fails the same before and after.)

## Decisions (asked)

1. **Scope**. Recommended: the templates, that is jolly-roger's nine nodes that publish nothing, template-commit-reveal's ten and template-zk-game. Left for the next cascade that reaches them: `demo` and `website` (their push publishes, and visitors would see no change) and the games and sites (four LAN hashes, two production sites). conquest takes it by itself.
2. **Live accounts stay `MNEMONIC_<network>`**, no `localAccounts`. Measured with `sepolia` declared as in template-ethereum-contracts: `MNEMONIC_sepolia=SECRET`, which README.md documents, is then read as the phrase itself and refused, and the `MNEMONIC` fallback no longer applies to that network. The encrypted keystore is already reachable through `SECRET`. Look again when Hardhat goes.
3. **The in-process chain is not taken**. It would need: `webevm` 0.13, `@webevm/devnode` and `evm2-wasm` in `contracts/` (the web app is on webevm 0.11, so either two versions or a webevm cascade first, which touches the offline world); `contracts/utils/in-process-chain.ts` and `contracts/scripts/deploy-ephemeral.ts` rewritten on `createInProcessChain`; a `gas` on the calls whose revert a test names, since a call without one is refused at estimation with an undecoded message. The contract tests still use Hardhat's network helpers, so it removes no dependency by itself. It belongs with the removal of Hardhat.

## Steps

| step | nodes | what |
|---|---|---|
| RK1 | jolly-roger `main`, then its nodes top down | the change, `@rocketh/web` and the comment on the signer in `web/src/lib/embedded/deploy.ts` at `with/embedded-chain` |
| RK2 | template-commit-reveal's ten nodes, template-zk-game | merge, their own `rocketh/config.ts` by intent |

Each node: its `verify` with `OFFSHOOT_STEM_REFS` on the stems' preview heads, its contract tests, and the offline e2e where it has an offline world. Lockfiles are regenerated, watching that `@ethereumjs/*` stays at 10.1: webevm 0.11 breaks on 10.2, and its range admits it.

## Progress log

- 2026-12-24: measured and written; the decisions asked.
