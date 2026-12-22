---
title: "Four e2e suites open the navbar's drawer on the home page, which an app may frame without a navbar"
slug: e2e-suites-open-the-navbars-drawer-on-home
type: observation
status: resolved
created: 2026-12-22
source: reported by conquest (its commit 6abbd46b, `work/notes/observations/upstream-template-commit-reveal-overlays-suite-on-a-framed-main-page.md`) while messaging-launcher ML1 was waiting for its pushes; the `page.goto` calls read at jolly-roger `origin/main`, the failures not rerun here
---

An app may declare no navbar on any of its pages (`navbar: null` of `SurfaceChrome`, `NO_CHROME`, conquest-seams-5 LM3). `web/e2e/tests/app-install.e2e.ts`, `account-panel.e2e.ts`, `account-panel-scroll.e2e.ts` and `overlays.e2e.ts` (jolly-roger `main`) press "Open menu" on a literal `/`, and one test of `overlays.e2e.ts` does on `MAIN_PAGE.route`. conquest's home page and game page now draw no navbar, and it reports nine tests failing there for it: `app-install` 3, `account-panel` 2, `account-panel-scroll` 1, `overlays` 3.

The likely fix, conquest's and not designed here: those suites open the drawer on a page that carries the navbar, read from `#app-specific/e2e` (`LAYOUT_SHELL_ROUTE` is one already), and the step of "leads home from any other page" that opens it on home is skipped where home declares no navbar (`data-app-no-navbar`).

Not taken with ML1: its home is jolly-roger `main`, so it cascades to every node, where ML1 touches only the six that carry messaging. It needs the human's word and its own step.

Resolved by `docs/plans/navbar-suites.md` (NB1), which also moved `wallet-unresponsive.e2e.ts`, the fifth suite with the same assumption.
