---
title: "Dependabot Updates" runs fail: every transitive advisory ends in security_update_not_possible
type: task
status: backlog
created: 2026-12-01
from: QA baseline 2026-11-24, outside the findings (the human, 2026-12-01: "jolly-roger dependabot run fail, we can write an item for it too")
---

# Dependabot security updates fail on transitive advisories

## Why

The "Dependabot Updates" runs on jolly-roger fail on `main`: 184 failures against 20 successes in the last 300 runs (failures from 2026-03-19 to 2026-11-29, `gh run list -R wighawag/jolly-roger -w "Dependabot Updates"`). They are not a workflow file of ours: jolly-roger has Dependabot SECURITY updates switched on in the repo settings (`gh api repos/wighawag/jolly-roger/automated-security-fixes` answers `enabled: true`) and NO `.github/dependabot.yml`, so GitHub starts one dynamic job per open alert (73 open alerts on 2026-12-01).

Cause, from the ten failed runs of 2026-11-29 (base commit d2ece3a7; `gh run view <id> --log-failed`): each one ends with error type `security_update_not_possible`, `conflicting-dependencies: []`, for a TRANSITIVE dependency of `pnpm-lock.yaml`:

| dependency              | locked (Dependabot's "latest resolvable") | lowest fixed | brought in by (declared range)                                                 |
| ----------------------- | ----------------------------------------- | ------------ | ------------------------------------------------------------------------------ |
| sharp                   | 0.35.3                                    | 0.35.5       | pwag 0.8.0 (`^0.35.0`)                                                         |
| source-map-js           | 1.2.1                                     | 1.2.2        | postcss 8.5.26 (`^1.2.1`), css-tree, @tailwindcss/node                         |
| devalue                 | 5.9.0                                     | 5.9.3        | svelte 5.56.9 (`^5.8.1`), @sveltejs/kit                                        |
| axios                   | 1.19.0                                    | 1.20.0       | wait-on 9.1.0 (`^1.18.1`)                                                      |
| adm-zip                 | 0.6.0                                     | 0.6.1        | hardhat 3.21.0 (`^0.6.0`)                                                      |
| undici                  | 6.28.0                                    | 6.29.1       | @actions/http-client 4.0.1 (`^6.23.0`), hardhat-utils                          |
| @vitest/mocker          | 4.1.11                                    | 4.1.12       | vitest                                                                         |
| postcss-selector-parser | 6.0.10                                    | 6.1.5        | @tailwindcss/typography 0.5.20                                                 |
| @hono/node-server       | 2.1.1                                     | 2.1.6        | (transitive)                                                                   |
| zod                     | 3.25.76                                   | 4.6.6        | hardhat-keystore, hardhat-node-test-runner, hardhat-zod-utils, abitype (zod 3) |

For most of them the parent's range already admits the fixed version, yet Dependabot reports the locked version as the latest resolvable. The job definition shows `"allowed-updates":[{"dependency-type":"direct","update-type":"all"}]`, and Dependabot's transitive updates in pnpm lockfiles are limited; which of the two blocks it was not established (inference, not verified). The direct-dependency jobs did succeed (they opened PRs #18 to #32, all closed since). zod is different: the fix is a major (4.x) the hardhat plugins do not accept, so no lockfile refresh reaches it.

So the red runs are Dependabot saying "I cannot fix this alert", once per alert, again on every lockfile change. The alerts themselves are real.

## What (proposed)

1. Refresh the transitive resolutions on jolly-roger `main` so the alerts close: `pnpm update --depth Infinity <names>` (or `pnpm up -r` for the listed packages) to move each within its parent's range to a fixed version, then the template tree's usual checks (verify, full e2e) and the `pnpmDepsHash` recompute. Cascade it like any lockfile change (or, better, land the bumps at their home level: packages shared with template-svelte belong there).
2. For an advisory no in-range version fixes (zod 3 under hardhat), either bump the parent when it accepts the fix, add a range-keyed `overrides` entry in `pnpm-workspace.yaml` with its reason (as the existing `cookie@<0.7.0` one does), or dismiss the alert with a reason (dev-only, not shipped in the static client). That is the human's call per package.
3. Decide, with the human, whether jolly-roger keeps automated security updates on. If yes, consider a `.github/dependabot.yml` (an `npm` entry for `/` with `allow: [{dependency-type: all}]`) so transitive updates are allowed, and check whether that turns the failures into PRs; if not, switch the setting off and rely on the alerts plus periodic refreshes like step 1.

## Descendants

No repo of the tree has a `.github/dependabot.yml`, and among those checked (template-svelte, template-svelte-shadcn, template-commit-reveal, bleeps, stratagems, mandalas, reveal-or-die) none has security updates on: template-svelte, template-svelte-shadcn and template-commit-reveal have alerts disabled; bleeps (99 open alerts), stratagems (100) and mandalas (81) have alerts but no "Dependabot Updates" runs; reveal-or-die has 0. So the failing runs are jolly-roger's alone, but the vulnerable resolutions are shared down the tree through the cascaded lockfiles: step 1 at the right home level clears them for the descendants too.

## Acceptance

- The transitive advisories with an in-range fix are closed on jolly-roger (and its descendants after the cascade).
- Each remaining alert has a recorded decision (parent bump, override with reason, or dismissal with reason).
- The security-updates setting is decided; new "Dependabot Updates" runs are green, or none run.
