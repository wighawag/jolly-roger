# Plan: the navbar's e2e suites on a page that carries the navbar (NB)

Written 2026-12-22 by the session jolly-roger/messaging-launcher-seam, after `messaging-launcher.md`, on the human's word there ("well I give my go-ahead for this"). The policy is `docs/plans/README.md`; this file names only what is its own.

**One session, not a relay.** Preview prefix `tf-NB*` (reserved in README.md). **Pushes**: asked once with `human_ask`, every push listed.

## Why

An app may declare no navbar on its home or main page (`NO_CHROME`, `conquest-seams-5.md` LM3). Five suites of jolly-roger `main` drive the navbar on a literal `/` or on `MAIN_PAGE.route`, so they fail in such an app: `app-install`, `account-panel`, `account-panel-scroll`, `overlays` (conquest's nine failures, `work/notes/observations/e2e-suites-open-the-navbars-drawer-on-home.md`) and `wallet-unresponsive`, which connects from the navbar and which conquest did not name.

## Decisions

1. **The page is `LAYOUT_SHELL_ROUTE`** of `#app-specific/e2e`, not a new name: it is by definition a page with the navbar above the content, `/` in every template, and an app with a full-bleed home names its own already (conquest: `/transactions/`), so no app writes anything more. Its comment in `web/e2e/routes.ts` says the second use, and that it is not the explorer, which `overlays` goes to from it.
2. **`overlays`' back gesture runs there too**, not on `MAIN_PAGE.route`: the test is about the history entry, on any page, and a game's page is the first to drop its navbar.
3. **"Not offered on home" asks nothing of a home page with no navbar**, read from its declared handle (`data-app-no-navbar`), so a navbar merely lost still fails.

## Steps

| step | home | what | done when |
|---|---|---|---|
| NB1 | jolly-roger `main` (web e2e only), then the cascade | the five suites and the comment; cascaded to jolly-roger's ten other branches and template-commit-reveal's ten. bleeps, mandalas, template-zk-game, duel-in-the-dark and the games below template-commit-reveal take it at their next cascade; conquest takes it itself | the suites green with the navbar on home and with `NO_CHROME` declared there (a local edit, never committed); each node's `verify` and `offshoot tree check` green on the preview heads; the pushes asked and done; conquest told |

## Progress log

- 2026-12-22: NB1 built at jolly-roger `main` and cascaded, every merge clean, the same six files at every node. jolly-roger: `main` `c6e5e3b3`, `with/local-signer` `2f000fda`, `with/embedded-chain` `1486b628`, `website` `a0a64939`, `with/hosted-account` `b37192f3`, `with/sync` `940bb9c5`, `with/push-notifications` `9ca99599`, `integration` `05b0d3d1`, `with/messaging` `0cf38fcd`, `with/services` `ba9388c3`, `demo` `e579442e`. template-commit-reveal: `main` `86ab0da87`, `upstream/with/services` `cf03b032b`, `with/pixi-js` `92e57f35d`, `with/nft-identity` `760578dfe`, `with/fuzd` `2c17b9c12`, `with/all` `4bf51e6a0`, `with/nft-identity-fuzd` `4ce7a2810`, `with/fuzd-pixi` `c60fb18b5`, `with/services` `0032503ea`, `with/all-services` `708198dfb`. Control: the old suites on a home page declaring `NO_CHROME` fail ten tests (conquest's nine and `wallet-unresponsive`). New: the whole chromium suite at jolly-roger `main` green (80) both ways; the five suites with `layout-shell` and `home` green both ways at jolly-roger `demo` and template-commit-reveal `with/all-services`, and with no navbar on home at template-commit-reveal `main`. Each node's `verify` and `offshoot tree check` green with `OFFSHOOT_STEM_REFS` on the preview heads; under three parallel verifies five template-commit-reveal nodes failed first on 5 s timeouts of the embedded-chain tests or the known `tab-navigation.test.ts` flake, two green on the second try, `main`, `with/pixi-js` and `with/fuzd` green alone. template-commit-reveal's main checkout still carries its uncommitted `pnpm-lock.yaml`, left alone (h_4Q1FjKbW, given for ML1).
