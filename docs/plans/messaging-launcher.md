# Plan: an app says whether the messaging launcher shows, and where (ML)

Written 2026-12-22 by the session jolly-roger/messaging-launcher-seam, spawned by conquest/feedback/fifth-playtest on the human's "Yes" in that session (an option at jolly-roger, brought down to conquest's stem). The policy is `docs/plans/README.md`; this file names only what is its own.

**One session, not a relay.** Preview prefix `tf-ML*` (reserved in README.md). **Pushes**: asked once with `human_ask`, every push listed.

## Why

`web/src/lib/context/AcrossPages.svelte` (jolly-roger `with/messaging`) mounts `MessagingPanel` on every page with its corner written there: bottom-left at jolly-roger, bottom-right at template-commit-reveal's `with/services`. An app could change neither the corner nor whether the launcher shows without editing that stem file. conquest covers its End turn button with it, moves it by CSS over a test id, and wants none until it has a persistent world (its observation `upstream-jolly-roger-messaging-launcher-corner.md`, its task `no-missiv-launcher`).

## Decisions

1. **One optional export of `#app-specific`**: `MESSAGING_LAUNCHER`, `{shown?: boolean; corner?: 'bottom-left' | 'bottom-right'}` (type `MessagingLauncher`), read by `web/src/lib/context/messaging-launcher.ts` off the module with `in` first, as `#lib/play-chrome.js` reads `PLAY_CHROME`. An object rather than one word (`'none'`), because a hidden launcher still has a side: the panel opens from it.
2. **Absent is today's launcher in each node.** The node's corner is the argument of `messagingLauncher(corner)` in its `AcrossPages.svelte`: none at jolly-roger (bottom-left), `'bottom-right'` at template-commit-reveal's `with/services`, which already diverges in that file for it. Rejected: moving that default into the reference game's module (`placement/game.ts`), since a game that omits the reference game and declares nothing would have its launcher move.
3. **Only the launcher goes; the panel stays.** A clicked direct-message notification (`openConversation`), its hand-off in a loaded URL and "Switch account" open the panel, and an app may open it from a control of its own (`messaging.panel`). Unmounted, each would change the panel's state and show nothing.
4. **The suites hold, they do not skip.** Where the launcher is declared hidden the panel renders a hidden handle (`data-app-no-messaging-launcher`, the way `SurfaceNavbar` renders `data-app-no-navbar`), and the suites open the panel through one fixture, `openMessages` (`web/e2e/fixtures/messaging.ts`): the launcher where there is one, what it calls where there is the handle. So an app declares it once, in `#app-specific`, and a launcher that is merely lost still fails. Rejected: a second declaration in `#app-specific/e2e` with a test holding the two equal, and skipping, which would leave messaging untested in an app that hides only its launcher.

## Steps

| step | home | what | done when |
|---|---|---|---|
| ML1 | jolly-roger `with/messaging`, then the cascade | the export, its reader, the panel's `launcher` prop and handle, the fixture; cascaded to every node that carries messaging: jolly-roger `with/services` and `demo`, template-commit-reveal `upstream/with/services`, `with/services` (its corner as the argument, `services.e2e.ts` and its own `messaging.e2e.ts` on the fixture) and `with/all-services`. conquest takes it itself | each node's `verify` and `offshoot tree check` green on the preview heads; the suites that open the panel green with today's launcher and with `{shown: false}` (a local edit, never committed) at `with/messaging` and at template-commit-reveal; the pushes asked and done; conquest told |

## Progress log

- 2026-12-22: ML1 built at jolly-roger `with/messaging` `e7d98983` and cascaded: `with/services` `110a4440`, `demo` `7fc25138`; template-commit-reveal `upstream/with/services` `864b8b27b` (its two lists its own), `with/services` `12bf2a2a5` (its corner as `messagingLauncher`'s argument, `services.e2e.ts` and its `messaging.e2e.ts` on `openMessages`, `context/app.ts` and `README.messaging.md` omitted again), `with/all-services` `4378320bb` (`messaging.e2e.ts` omitted again). No other node carries messaging. Each node's `verify` and `offshoot tree check` green with `OFFSHOOT_STEM_REFS` on the preview heads (the known `tab-navigation.test.ts` flake under parallel verifies at `with/all-services`, green alone). In chromium: `messaging.e2e.ts` at `with/messaging`, jolly-roger `with/services` (today's launcher only there) and template-commit-reveal `with/services`, `services.e2e.ts` at template-commit-reveal's two, `hosted-other-account-dm.e2e.ts` at `with/all-services`, green with today's launcher and with `{shown: false}`; a throwaway probe found the launcher bottom-right on `/`, `/play/` and `/offline/` when nothing is declared, and none on any of them when hidden. template-commit-reveal's main checkout carries an uncommitted `pnpm-lock.yaml`; on the human's word (h_4Q1FjKbW) the work stayed in worktrees and left it alone.
