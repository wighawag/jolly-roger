# Two gas limits, before and after Glamsterdam

Ethereum's Glamsterdam upgrade (Sepolia 2026-10-06, mainnet 2027-01-26 14:40:23 UTC) makes new storage several times dearer, so a fixed gas limit is right on one side of it only. The human's wish (2026-12-31): "yes, we should maybe be able to set different limit per chain ?", and their choice between three ways: "B: before and after, switched per chain". Prefix `tf-GL*`, one session (`gas-limits/after-glamsterdam`), not a relay: every push is asked.

## What was built

- **jolly-roger `with/local-signer`**: `core/connection/gas-rules.ts` says which prices a chain charges at a moment. By the upgrade's time (`glamsterdamTime` in a chain's properties, or the announced times of Ethereum, Sepolia and Hoodi), and by the chain's latest block, whose header carries `blockAccessListHash` since the upgrade. The block has the last word, because a device's clock may be wrong. The price of a credit follows (`creditsGasMultiplierAfterGlamsterdam`), and a payer keeps back the gas of a transfer that creates an account.
- **template-commit-reveal `main`** (and its numbers at `with/nft-identity`): a deployment declares `commitGasAfterGlamsterdam` and `revealGasAfterGlamsterdam` beside the two it had. The adapter looks at the latest block before each commit and reveal and sends the limit that holds when it lands; a reveal handed to a scheduler gets the limit of when it will be sent. A deployment that declares one pair (conquest and infinite-gambit on Sepolia) has it on both sides. `GasBudget.test.ts` holds each pair to its worst case under its own rules, by sending with less than what is declared.
- **stratagems**: its own pair. Its chunk of 32 needs 16,150,273 after, so 18,600,000, which a chain before the upgrade refuses (its cap is 16,777,216).
- **voxlings**: one higher figure each, since it prices no credit from them and all fit under that cap. They moved to `contracts/js/gas.ts`, held by the contracts' suite on both sides.

## What a game does when it takes this

Nothing breaks if it does nothing: one pair stands on both sides. To be right after the upgrade it measures its worst cases under Hardhat's `amsterdam` (3.21 or later: 3.18 has an earlier draft, 12% too cheap for stratagems) and declares the second pair. gojiras-riposte sends its transactions itself, so it needs the same few lines (`gasRulesOf`, `gasLimit`) in its own page: 1,410,000 and 390,000. bomber-world and reveal-or-die estimate their turns; only their stipend and reserves are fixed.

**A limit covers the gas before refunds, and a receipt says the gas after them.** Stratagems' chunk uses 13.9M and runs out of anything under 14.2M on the same node. So a budget test sends with the limit instead of comparing with a receipt.

## What is left

- **Base** has no date and plans its own price of new storage. When it announces one: declare `glamsterdamTime` for 8453, and measure there. Until its date is declared, a reveal scheduled with fuzd before the upgrade and sent after it keeps the old limit; the page sees the upgrade by itself and can still reveal.
- **playnet and the LAN box** are ours: their genesis files stop at the fork before. Before moving them, gojiras-riposte needs its second pair and conquest a higher reveal limit there (22,936,364 needed, 15,000,000 declared).

## The cascade (GL2, 2026-12-31)

On the human's "Yes, after the other update" (h_yGXtz2xO), after AA11: 25 nodes, everything below jolly-roger `with/local-signer`. Not bleeps, mandalas and jolly-roger `website`, which carry no credits. conquest and gojiras-riposte take it by themselves. The nodes that lacked AA6 and AA9 take them in the same merges. reveal-or-die, bomber-world and infinite-gambit: higher reserves for a purchase, nothing else of their own; infinite-gambit keeps its one pair, measured after the upgrade. private-dual-in-the-dark no longer lists the files it carried early.

Checked: `verify`, contract tests, tree check and format at the 25 heads (voxlings' format was red before, files of its own), no lockfile changed, and the whole browser suite at each. Two read-only reviews of it. At `with/services` and `with/all-services` the launcher's corner is the node's own, which the first resolution had lost.

stratagems' "refuses a click before the board has loaded" is a race, in today's published version too: where the index was saved before the test's reload, the board comes back from storage and is never seen loading. Repeated in one run it fails from the second time on, before this and after. It should clear the storage, or hold the board rather than the logs.

## How to measure again

`docs/maintaining/gas/`: `record-hook.ts` and `record-config.ts`, copied untracked into a contracts package (`gl-hook.ts`, `hardhat.gl.config.ts`), record every transaction of a suite with the state it started from (`GL_OUT=<file> GL_HF=<hardfork> npx hardhat --config hardhat.gl.config.ts --network test test nodejs`); `names.mjs` names the functions; `least-limit.mjs` finds the least limit with which each dearest one succeeds on two live nodes (`OLD=<rpc> NEW=<rpc>`), by `eth_call` with that state. Nothing is sent. Not `gasUsed` from `eth_simulateV1`: some nodes report only the larger of the two dimensions of gas there.

## The measurements

Measured 31 December 2026. "Needs" is the smallest gas limit with which the worst transaction found succeeds, from the same starting state: "before" on Base's node (old rules), "after" on Sepolia's (new rules). Figures marked * come from the local simulator plus 3%, because the replay did not work for that case. The cases are the dearest ones in each game's own contract tests, plus the worst-case tests where a game has them; a game without such a test may have a dearer case nobody wrote.

### The table

| Game | Transaction | Limit today | Needs, before | Needs, after | After: enough? | Where it is deployed |
| --- | --- | ---: | ---: | ---: | --- | --- |
| template-commit-reveal (main, fuzd, pixi, services) | commit | 175,000 | 160,244 | 600,849 | NO | nowhere public |
| | reveal | 600,000 | 558,809 | 2,401,115 | NO | |
| template, NFT identity (all, all-services) | commit | 155,000 | 141,404 | 491,382 | NO | nowhere public |
| | reveal | 425,000 | 384,921 | 1,485,725 | NO | |
| stratagems (new version) | commit | 170,000 | 155,152 | 596,271 | NO | not deployed yet, planned on Base |
| | reveal, 32 placements | 7,000,000 | 6,341,123 | 16,150,273 | NO | |
| stratagems alpha1 (old page) | reveal | 100,000 + 200,000 per move | not measured | not measured | expected NO | Base |
| gojiras-riposte | enter | 450,000 | 331,203 | 1,225,601 | NO | playnet |
| | reveal | 250,000 | 124,000* | 339,000* | NO | |
| voxlings | commit | 500,000 | 197,000* | 876,000*, and 205,000 more to pay a new account | NO | nowhere public |
| | reveal | 3,000,000 | 618,893 | 1,936,000* | yes | |
| | record a death | 1,500,000 | 490,000* | 1,705,000* | NO | |
| | settle a missed reveal | 1,500,000 | 237,258 | 652,000* | yes | |
| | advance the cycle | 400,000 | 88,322 | 271,000* | yes | |
| private-dual-in-the-dark | claim a timeout | 300,000 | 91,757 | 272,260 | yes, 10% spare | playnet |
| | a proven action | estimated | 3,277,861 | 3,442,000* | yes (credit priced at 4,000,000) | |
| conquest | commit | 520,000 | 130,584 (463,311 in its own test, new rules) | 479,558 | yes, 8% spare | Sepolia, playnet |
| | reveal, 64 actions | 25,000,000 on Sepolia, 15,000,000 on playnet | 10,345,361 | 22,936,364 | yes on Sepolia, 9% spare; playnet NO if it upgrades | |
| | join | 700,000 | 151,206 | 600,086 | yes | |
| | forfeit | 400,000 | 122,437 | 260,055 | yes | |
| infinite-gambit | commit | 1,930,000 | 380,085 | 1,645,917 | yes | Sepolia |
| | reveal | 3,090,000 (3,380,000 at a table) | 441,950 | 2,650,000* (its own test's worst) | yes | |
| bomber-world, reveal-or-die | commit, reveal | none: the page estimates | 107,542 / 695,780 | 365,516 / 1,902,226 | yes: the numbers only price a credit (5,100,000), which still covers a turn | nowhere public |
| bleeps, mandalas | none | none in the page | | | yes | mainnet |
| fuzd | money sent to its own sending account | 30,000 | 21,000 | 21,000 | yes (that account already exists) | Sepolia and others |

In conquest's row the old-rules commit is a table's very first commit in a cheaper case; the figure that matters, after the upgrade, is the measured one.

Conquest's contracts on Sepolia also include the template's own example game, with the template's old limits. It would fail there. It is not conquest's game.

### Numbers that only hold money back

These come from jolly-roger and the template, are in every game, and are never sent as a limit. They decide how much money must stay in the account that pays. Too low means a wallet can refuse a payment when the account is nearly empty, not a lost turn.

| Number | Today | Needs, after |
| --- | ---: | ---: |
| a transfer, to an account that does not exist yet | 21,000 | 204,600 |
| authorising the browser's key | 150,000 | about 231,000 |
| creating a table | 400,000 | about 1,021,000 |
| the template's purchase | 600,000 | about 770,000 |

### Which chains, and when

Asked of each chain's own node, with one new account paid in a block of a chosen date.

| Chain | New prices |
| --- | --- |
| Sepolia | since 6 October 2026 |
| Hoodi | since 15 December 2026 |
| Ethereum mainnet | 26 January 2027, 14:40 UTC (the node switches exactly then) |
| Base, Base Sepolia | no date in its software. Base plans its own version and has not chosen its price for new storage |
| OP Stack chains | "no schedule yet" (Optimism's tracking issue 23015) |
| RISE, RISE testnet | no date in its software |
| playnet, the LAN box | old rules; ours to decide (their genesis files stop at the fork before) |
| MegaETH testnet, Somnia testnet | their own prices, already different from Ethereum's |

### Where a limit is written

No contract reads a gas limit. The limits are in the deployment record that is built into the page, so new numbers need a new build of the page and no new contracts. One exception: a reveal handed to fuzd carries the limit it had when the player committed, and fuzd refuses to send it if it needs more. The player's page then has to reveal instead.
