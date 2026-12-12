# Plan: an indexer, push notifications, messaging and high scores, across the template tree (brief)

Written 2026-11-16; done 2026-12-02 (K5f, the last step), except high scores (F4a to F4c), postponed by the human on 2026-11-17. This file is the plan's BRIEF since 2026-12-06 (step TR1 of `docs/plans/template-tree-review.md`): what is still standing and what is open. Everything else, verbatim and in its original order, is in `docs/plans/archive/template-tree-features-log.md`: the step prompt (its Rules are now the cascade rules of `docs/plans/README.md`), the decisions P-1 to P-5, every step's section (Start here, Do, Done when, its decisions, its "As built") and the Progress log. A pointer elsewhere to "the features plan, step X" or a decision id (F1-12, K2-5, K5-17, ...) resolves there.

## Where things stand

- Every step below is done and pushed but the three postponed ones. The tree as the features left it is the base the local-dev plan built on (`docs/plans/local-dev.md`); what is true of the tree TODAY is in that brief's "Notes for Phase 2" and in `docs/analysis/template-tree-review-2026-12-06.md`, not here.
- The measurements this plan started from are in `docs/analysis/template-tree-2026-11-16.md`.
- Pushes: this plan asked for every push (its P-3); the policy now is `docs/plans/README.md` "Pushes".

## Steps

Done (each line: the step id and its subject; its section and "As built" in the archive):

- [x] L1a: the svelte line levelled, its leaves given an `offshoot` branch, conquest-demo's verify fixed
- [x] L1b: jolly-roger and below levelled, the format fix, the e2e baseline
- [x] I1: infinite-gambit's 118-commit cascade
- [x] H1: stray branches, symlinks, mis-tracked branches, stale records
- [x] C1a, C1a2, C1b: `@etherplay/connect` 0.17.3 across the tree, the reload race pinned
- [x] V1: the divergence check at the root, the lists of the nodes F1 to F4 cross
- [x] F1a, F1b: `with/indexer` at jolly-roger, then template-commit-reveal's second root `upstream/with/indexer`
- [x] S1: push-notification-server authenticated `/push`, ownership proof, idempotency, nodejs platform
- [x] S2a, S2b, S2c: the trigger service, moved into etherfold as `@etherfold/triggers`
- [x] F2: `with/push-notifications`
- [x] S3: missiv reviewed, rebuilt and released as 0.4.0
- [x] F3: `with/messaging`
- [x] P1: the contracts page made copyable
- [x] K1a, K1a2, K1b, K1c: jolly-roger's core patched below it gone home, `MAIN_PAGE`, `indexed-state.ts` on `createIndexed`
- [x] K2a, K2b, K2c: the offline world's shared boot
- [x] K3a to K3e: the svelte line's seams, the contracts-page fixture, the faucet as a capability
- [x] K4a, K4a2, K4b, K4c, K4d: solidity-proxy's routers, rocketh 0.26, hardhat-deploy 2.4, the contracts type-check
- [x] K5a to K5f: SvelteKit 3 across the tree

Open, postponed by the human on 2026-11-17 ("each game might need different ways to handle highscore and this does not seem to be a crucial feature to have at the moment"); they come back only when the human asks, re-specified then (whether a shared score lifecycle fits the games at all is the first question). Their sections, the record of what was measured and proposed, are in the archive:

- [ ] (postponed) F4a (template-commit-reveal `main`): a table's end and its scores in the base
- [ ] (postponed) F4b (template-commit-reveal `with/indexer`, needs F4a): high scores indexed
- [ ] (postponed) F4c (the games, needs F4b): the games record their scores through the base

## The structural fact every feature meets

**A node branch has either in-repo stems or one cross-repo `stemBranch`, never both**: offshoot-fanout refuses the combination (`packages/offshoot-fanout/src/config.ts:200-208`, "a branch has one or the other"). template-commit-reveal reaches jolly-roger through ONE edge, `main` fed from `integration`. So a layer built at jolly-roger beside `integration` reaches template-commit-reveal only by entering `integration` (and so every game, template-zk-game included), unless template-commit-reveal grows a second ROOT branch fed from that layer. Several root branches in one child repo, each with its own `stemBranch`, are supported (`nodes.ts:282`). This is why template-commit-reveal's own README for `with/indexer` said "not jolly-roger", and it is what decision F1-2 answers.

## Notes to carry

Reminders the user asked to keep, so a later step does not lose them. A step that touches the subject reads its note and either acts on it or carries it forward.

- **The dev processor-bundle middleware is stratagems' FOR NOW (F1-12, 2026-11-16).** `stratagems/web/vite.processor-bundle.ts` (df641fc8) serves `processor.bundle.js` in dev from the indexer's watch build and reloads the page on a new bundle; without it a stale copy in `static/` left the board on "Loading the board..." for good. Any game that PUBLISHES a processor bundle needs the same thing. Checked at F1b (2026-11-18: the reference game still publishes none, so it stays), and at K3's measure (2026-11-22: only stratagems has `vite.processor-bundle.ts` or a publishing build, so it stays). REVISED at the conquest-tree plan's CB1b (2026-12-12, the human's word, h_GkjCd8Zz): no template home for the middleware. A dev server has no snapshot to match, so the better fix is stratagems' own: its worker imports the processor in dev (etherfold's module path with `reconfigureFromHotUpdate`, no reload) and fetches the bundle only in a build, which deletes the middleware (stratagems `work/notes/ideas/the-dev-worker-imports-the-processor.md`). The end state the human suggested: etherfold ships a Vite plugin for both sides, and jolly-roger `main`'s `web/src/lib/indexer/README.md` (where `host.ts` and its `processorBundle` now live) documents it for an app that publishes a snapshot, a doc line and no code. Check this whenever a game adds `etherfold build --publish`, or etherfold gains such a plugin.

- **S1-3's package must fit missiv and @etherplay/connect (found by S3a, 2026-11-17).** missiv's publication message is byte-identical to `@etherplay/connect-core`'s `originPublicKeyPublicationMessage`, which connect pre-signs at sign-in for hosted (email, OAuth) accounts that can never sign it again, so its text is frozen and one of the two copies should import the other. The verifier must take the ORIGIN, not rebuild it from a domain (missiv's `fromDomainToOrigin` makes every non-localhost origin `https://`, which breaks an http LAN dev stack). And the package should also carry the signed-request envelope of S3-6 (a purpose tag, the server origin, the route, a timestamp and the body hash), because the delegate key it verifies is connect's origin account, which also signs on chain. Checked at S1 (the push lane builds the package) and S3b. Evidence: missiv `work/notes/findings/publication-message-shared-with-etherplay-connect.md` and `work/notes/observations/signed-requests-are-replayable-and-undomained.md` on `tf-S3/main`. **Answered (2026-11-17)**: the push lane accepted all three and builds them before its first publish, under MIT.
