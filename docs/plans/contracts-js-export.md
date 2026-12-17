# Plan: the contracts package exports a game's own TypeScript (`./js/*`) (JX)

Written 2026-12-17 by the session template-tree/contracts-js-export, spawned by conquest/design on the human's word in that session ("do the TCR export thing by spawning a session for it"). The policy is `docs/plans/README.md`; this file names only what is its own.

**One session, not a relay.** Preview prefix `tf-JX*` (reserved in README.md). **Pushes**: each asked of the human with `human_ask`.

## Why

conquest keeps its rules library and its indexer processor in the contracts package, under `contracts/js/rules/` (conquest `12dc6217`: `docs/adr/0001-solidity-is-the-single-authority-on-the-rules.md`; the ask in `work/notes/observations/upstream-tcr-contracts-package-js-export.md`). template-commit-reveal's contracts package exported only `.` (`dist/js/index.js`), so a game's own file under `contracts/js/` could not be imported without editing the stem's `contracts/package.json`.

## JX1: `"./js/*": "./dist/js/*"` at template-commit-reveal `main`, cascaded to its eight variants

- **Home**: template-commit-reveal `main`, where `contracts/js/` exists and `tsconfig.json` compiles it. jolly-roger `main` has no `contracts/js` and does not compile one, so the entry there would point at nothing.
- **Shape**: a plain sub-path pattern beside `./utils/*` and `./deploy/*`, no `types` condition: tsc writes each `.d.ts` beside its `.js` in `dist/js/`, so TypeScript (node16 and bundler resolution) finds the types by the same substitution, and a plain string matches every condition (browser, node, import). `.` stays (the template's index; removing it is not asked). A game imports `template-commit-reveal-contracts/js/<path>.js`, nested folders included (`.../js/rules/index.js`).
- **Checked**: a throwaway `contracts/js/rules/index.ts` resolved with its types through svelte-check (a `@ts-expect-error` on a wrong argument type held), through vitest's Vite resolution and through plain Node, then was removed. Pinned by `web/test/lib/contracts-js-export.test.ts` (template files only), and `.offshoot-divergences` says why `contracts/package.json` differs.
- **Cascade**: every branch of template-commit-reveal (`with/pixi-js`, `with/nft-identity`, `with/fuzd`, `with/services`, `with/all`, `with/nft-identity-fuzd`, `with/fuzd-pixi`, `with/all-services`), all clean merges, each verify green with `OFFSHOOT_STEM_REFS` on the previews. The games take it by their next cascade: none uses it yet; conquest takes it by its own. A game that renamed its contracts package or omits `contracts/js` (reveal-or-die, stratagems) omits or diverges `web/test/lib/contracts-js-export.test.ts` then, as it does `offline-players.test.ts`.

## Progress log

- 2026-12-17: JX1 built and verified on `tf-JX1/*` (main `dbb1b95cb`, with/all-services `e37fdd153`), reviewed (one plan clause and a test name fixed).
- 2026-12-17: JX1 pushed to template-commit-reveal (`main` and its eight variants, fast-forwards); conquest/design told; previews removed.
