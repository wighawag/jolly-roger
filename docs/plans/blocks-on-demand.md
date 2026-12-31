# Games on a chain that makes blocks only on demand

Asked by the human in conquest's session on 2026-12-30: "idle clock: we should make conquest (and TCR) works with playnet on-demand block creation if we can and if we cnanot do nicely, we should consider a different playnet ?". Prefix `tf-OB*`, one session (`templates/on-demand-blocks`), not a relay: every push, merge and release is asked.

## The problem

Playnet makes a block when a transaction waits, one more after it, then one every 300 s. A contract is judged at the time of the block that mines it, which is now, but what a page asks before sending is answered at the last block's time, up to 300 s behind. Measured in conquest's `work/notes/findings/conquest-on-playnet.md`: a page shows too much time, a move allowed now is refused by its estimate, and fuzd sends a reveal up to 300 s late.

## What was built

- **OB1, jolly-roger.** A chain declares `blocksOnDemand: true` in its properties, with its `averageBlockTimeMs`. `core/connection/chain-clock.ts` (`main`): its time is the node's where it says it, else the device's, corrected by what the blocks prove. `core/connection/present-time.ts` (`main`): the connection's clients and the payment rail's ask `eth_call` and `eth_estimateGas` at 'latest' with that time as a block override; a transaction to be filled without gas is estimated first, since `eth_fillTransaction` ignores the override (measured on playnet). `with/local-signer`: the signer's client too. `with/embedded-chain`: a chain in a tab never has it, whatever the deploy config says, because its properties are copied from the build's chain.
- **OB2, template-commit-reveal `main`.** The chain time is that clock, and the block time the declared one. A cycle read while the device was ahead is forgotten once the clock is set back. An indexed board folded up to the chain's last block is as of now.
- **OB3, fuzd.** `&blocksOnDemand=true` in the suffix of a chain's rpc: the time is the server's clock, a second behind, never before the last block's, and the validity estimate is made at that time.

**The indexed board was not in the request, and the fix would have failed without it.** Its cycle is the last block's, so with the right clock a page opened on a quiet chain would have said "catching up" and refused every move until the next block. It is now stamped with the clock's time when no block has been made since the last one folded, two block times after that block at the earliest, so that its changes have been read.

## What it does not break, and what is left

- **Other chains**: not wrapped, so the same requests (tested). The indexer and the transaction observer read `connection.provider`, which is never wrapped.
- **A wrong device clock** does not matter where the node says the time (the human's idea, 2026-12-31): `core/connection/node-time.ts` reads the HTTP `Date` header of an answer of the node, before the first read and then once a minute. It needs no RPC method, only `Access-Control-Expose-Headers: Date` at the server, which playnet's box has from etherplay-boxes `feat/node-time`. Measured on playnet with a device two hours fast, and two hours slow: the read was right to the second. Without the header: a slow device is brought up to the last block, and a fast one shows and reads the future until a block arrives (at most 300 s). The contracts judge by their own blocks all along.
- **A wallet's own provider**, which reads go through once it is connected: one that refuses the parameter (JSON-RPC -32602) is asked again without it, and one that ignores it answers as before. Not tried with a real wallet. A wallet that serves a block from its cache can make the clock slow by the cache's age, as it always could.
- **A wallet asked to send without gas** estimates by itself, at the last block. The template's sends carry their gas.
- **Nodes**: Reth takes the parameter on both methods (playnet, publicnode's Sepolia). drpc's Sepolia could not route such an estimate, so a chain must not declare `blocksOnDemand` before its node was tried.

## Checked

Two read-only reviews; the first found five faults (a clock put right that drifted ahead again, a cycle opened before the last reveals were read, ends of cycles skipped after a correction, and two limits of fuzd's option to say out loud), the second one more, and a third, of the node's time, two; all fixed, each fault of the code with a test. Unit tests and type checks on every preview; template-commit-reveal's e2e suite (94 passed) on its preview before the node's time was added, which only a chain that makes blocks on demand asks for. The box's VM test and flake check. On playnet itself, a script over these modules read 0 s behind where the plain client read 114 s behind. No browser has played on playnet with it yet: that run is conquest's.

## State

Built on `tf-OB1/main`, `tf-OB1/with/local-signer`, `tf-OB1/with/embedded-chain`, `tf-OB1/with/sync`, `tf-OB1/integration` (jolly-roger), `tf-OB2/main` (template-commit-reveal) and `feat/blocks-on-demand` (fuzd). The cascade is the one of the next update of every project (orchestrator:templates-without-hardhat). The run on playnet is conquest's, once it has taken the update and declares `blocksOnDemand`.
