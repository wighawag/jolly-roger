# Plan: what testing the demo found, each fixed at its home

Written 2026-12-08 from the human's first test of `demo` on Vercel (a `vercel.app` preview URL, on a phone), triaged by the demo relay's DM3 session (h_DcEB1Jde: "go A, B, C"). Keep this file SHORT. The maintainer's policy is `docs/plans/README.md` (worktrees, gates, pushes, review, cascade rules).

**Run as a relay**, as `demo.md` is: one session per step, each spawning the next with the prompt below; every push ASKED (README's "a plan not run as a relay" rule, until the human grants this plan the relay push rule in their own words). Preview branches `tf-DF<n>/<branch>`. A fix lands at its home (the highest node or repository that has the code) and reaches `demo` by a cascade; ONE cascade at a time across the tree.

## The prompt for a step

`session_spawn(folder: /home/wighawag/dev/github/wighawag/jolly-roger, role: demo-fixes/<step id in lower case>, model: etherplay/claude-opus-5-5, prompt: <this block, verbatim>)`.

```
You are a session of the demo-fixes relay. Fetch (`git -C ~/dev/github/wighawag/jolly-roger fetch origin --prune`) and read jolly-roger origin/work docs/plans/demo-fixes.md in full. Take the next step: the first whose box is unticked and whose prerequisites hold. Call session_register with role demo-fixes/<that step id, lower case>. Read origin/work docs/plans/README.md (the maintainer's policy), ~/.pi/agent/AGENTS.md and the AGENTS.md of each repo you touch; for a cascade, /home/wighawag/.agents/skills/reconcile-template-tree/SKILL.md and README's "Cascade rules".

Do that ONE step: re-derive against today's origin heads (reproduce the defect first); bring every open decision to the human with human_ask as numbered recommendations; build test-first; a read-only reviewer subagent (model etherplay/claude-opus-5-5, with the README's command-cost rules) before each push; ask for every push, release, deploy and human gate. Record the step on a branch tf-<step id>/work of jolly-roger from the fresh origin/work (tick it, "As built" in ten lines at most, a Progress log entry in five at most, fix any later step it changed), and push it (asked). If a step up to DF5 remains, spawn its session with this prompt (the plan's copy, verbatim), then end your turn; after DF5, notify the human with assistant_notify (DF6 runs with demo.md's DM6, or on the human's word once DM4b and DM5 are done). No em dashes; no hard-wrapped Markdown prose.
```

## Steps

- [x] **DF1**: missiv's public chat room does not connect on Cloudflare (measured 2026-12-08 in `wrangler tail`: `GET /api/public/room/@<domain>/ws` answers 500, "Responses may only be constructed with status codes in the range 200 to 599", thrown from the CORS middleware rebuilding the 101 answer). In `packages/server/src/index.ts` the inbox socket is mounted ahead of `corsSetup`, the room's (`getPublicChatAPI`, under `/api/public`) is not. Fix in missiv (the room's upgrade ahead of CORS, its other routes behind it), a test that fails today, release (missiv's own release path), deploy the cf-worker (`pnpm run deploy`), check the room socket answers 101. jolly-roger's e2e runs missiv on Node, which is why it never showed. Taken by DM3's session.
  - As built (2026-12-08): missiv `main` a50c32b (pushed on the human's "go", h_3PERd3oy): the room's route mounted ahead of `corsSetup`, as the inbox socket's; a cf-worker test opening the room socket through the Worker (500 before, 101 after); a patch changeset for `@missiv/server`, `missiv`, `@missiv/bun`; the observation `cf-worker-room-upgrade-500-on-wrangler-dev` resolved. Deployed (version a747c0b5); `missiv.etherplay.io/api/public/room/@demo.etherplay.io/ws` answers 101. The npm release is missiv's "Version Packages" PR, the human's to merge; nothing in the demo waits for it.
- [ ] **DF2**: at jolly-roger `main`, two UI defects, then one cascade to every node below: (a) the "No Wallet App Found" dialog has two Cancel buttons: `web/src/lib/core/connection/ConnectionFlow.svelte` passes `onCancel` to `web/src/lib/core/connection/NoWalletFlow.svelte`, which draws its own beside the dialog's; (b) the navbar's account panel (`web/src/lib/ui/navbar/navbar.svelte`) overflows the screen with no scroll (on a phone, from `with/local-signer` down, where the sync and browser-access rows make it long; the fix is the panel's, at `main`). A test for each where there is behaviour (a component test for one Cancel).
- [ ] **DF3**: "Let this browser act for you" says "There is no way to pay from this browser yet" (`NO_PAYMENT_METHOD_EXPLANATION`, `web/src/lib/core/funding/payment-methods.ts`) to an email account on Sepolia while `demo` has a faucet (`PUBLIC_FAUCET_LINK`). `paymentMethods()` already keeps an empty account on offer given `faucetCanFund`. To find first: whether the delegation grant's caller (`with/local-signer`) passes it, and whether a hosted account can send the grant's transaction at all (if it cannot, a faucet does not help and the sentence is right, but should then say what does). Fix at the caller's home, then cascade.
- [ ] **DF4**: at `with/messaging`, the chat room offers "message this account" on your own lines (`web/src/lib/ui/messaging/RoomView.svelte`, `openConversation(author)`): hide it for your own address, a test, cascade to `demo`.
- [ ] **DF5**: the wallet host `accounts.etherplay.io` (etherplay-connect, not the template tree): (a) the consent page's text is nearly invisible (dark on dark: "<origin> is asking for:" and the permission line); (b) the first "sign in by email" spun forever before any code was sent, and a second attempt worked (one OTP received in total). Reproduce, fix in etherplay-connect, release, redeploy the host (the human's, if its deploy is), and bump connect where the template tree uses the changed package.
- [ ] **DF6**: measured on `demo.etherplay.io` once `demo.md`'s DM4b and DM5 are done (accounts, push and missiv are keyed by that origin, not a `vercel.app` preview): each of DF1 to DF5, folded into `demo.md`'s DM6 if that has not run yet.

## Progress log

### 2026-12-08, DF1 (DM3's session)

- The plan written on the human's "go A, B, C" (h_DcEB1Jde).
- DF1: missiv a50c32b pushed and deployed; the chat room's socket opens on Cloudflare. Next: DF2.
