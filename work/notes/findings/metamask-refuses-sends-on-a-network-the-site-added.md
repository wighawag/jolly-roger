---
title: "MetaMask 13.55 and later refuse every send on a network the site added while connected, which is every fresh dev chain id"
type: finding
status: open
created: 2026-12-04
source: "the real-wallet suite (LD14, jolly-roger main 2a785382), MetaMask 13.56.0 driven by dappwright 2.13.20, on a fresh dev chain id behind purgatory"
---

# A fresh dev chain id is a network the site adds, and MetaMask then refuses to send on it

## What happens

A user connects MetaMask to the app. The app is on a fresh dev chain id (every fresh `localup start`, or `DEV_CHAIN_ID=fresh`), which MetaMask has never seen, so the app's "Switch Network" step has MetaMask add it (`wallet_addEthereumChain`, through `@etherplay/connect`'s `switchWalletChain`). The user approves the add. From then on, every `eth_sendTransaction` on that network is refused at once, with no prompt:

```
{code: 4100, message: "The requested account and/or method has not been authorized by the user."}
```

The site still shows as connected, `eth_accounts` still returns the account and `wallet_getPermissions` lists both the account and the new chain. Measured, none of these fix it: a page reload, a second `wallet_switchEthereumChain`, `eth_requestAccounts`. These do: a new `wallet_requestPermissions([{eth_accounts: {}}])` (one more connect prompt), or disconnecting the site in MetaMask and connecting again. A network added in MetaMask itself before the site connects works.

It is MetaMask's own regression since 13.55.0, [MetaMask/metamask-extension#47773](https://github.com/MetaMask/metamask-extension/issues/47773) (open, Sev1-high when this was written): a network granted to a site incrementally gets an empty account list in the site's CAIP-25 scope, and the sender check now reads only that scope. The issue names two possible fixes on MetaMask's side.

## Why it matters here

Every fresh start under localup is a new chain id, so a MetaMask user meets this after every start, and the README's "the wallet asks to add the network and to connect the site again" is not what happens: the second prompt never comes and the send fails.

## Where it is handled

- jolly-roger `main`: the real-wallet suite's add-network test asserts the refusal, so it fails the day MetaMask (or the library) fixes it; the other send tests take the issue's workaround (`reconnectForMetaMask47773` in `web/e2e/wallets/metamask.ts`). The README tells a user to disconnect and connect again.
- Since LD18 (2026-12-04): `@etherplay/connect` 0.22.0 across the tree. After the add, the library asks MetaMask to connect the site again only when MetaMask refuses the account, and the app's network window says why; the workaround is gone from jolly-roger's suite, whose add-network test asserts that the first send after the add mines, before and after MetaMask's fix. A user who refuses that connect screen still has to disconnect the site in MetaMask and connect again (the README says so).
- Before LD18, etherplay-connect: on the human's word (inbox h_L5gAyzDE), session `etherplay-connect/metamask-47773` gives the library real MetaMask tests first, then re-grants the site's accounts after a successful add on a prompting wallet. When that is released, bump `@etherplay/connect` here, drop the workaround and turn the add-network test's assertion into "the send after the add works".

## Two more things the same runs measured

- MetaMask 13.56 no longer strands its nonce when only the node is replaced under it (F32's shape, which stranded 13.50 in the spike), whether the swap takes seconds (a hardhat node) or milliseconds (a fresh anvil): the next send is signed with the new chain's nonce and mines.
  - Corrected on 2026-12-04 (wallets/nonce-repro): that holds for jolly-roger's sends only, because `@etherkit/viem-tx-tracker` passes the node's pending nonce and MetaMask honours a nonce the dapp gives. A plain `eth_sendTransaction` after the same restart is still signed with the stale nonce on MetaMask 13.56.0 and 13.60.0 (measured in a standalone reproduction, see `work/notes/ideas/report-upstream-wallet-nonce-cache.md`).
- Right after the node comes back from a restart, MetaMask answers `eth_getTransactionCount` from its own state for a few seconds (0 for an account at 1), so a send in that window is refused as "nonce too low". A user who waits a moment is fine (for sends that pass their own nonce, as above); the suite waits for the two to agree.
