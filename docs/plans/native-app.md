# Plan: the site packaged as a native app, and signing in from it (PK)

Written 2026-12-28 by the packaged-apps session (etherplay-connect), on the human's go. The policy is `docs/plans/README.md`; this file names only what is its own.

**One session, not a relay.** Preview prefix `tf-PK*` (reserved in README.md). **Pushes**: PK1's on the human's "yes" to "can I push the template changes", asked with their list.

## Decisions

1. **The templates carry a script and a devDependency, no config.** `pnpm app` is [pagurus](https://github.com/wighawag/pagurus) (`@pagurus/cli`), which reads the name, icon, colour and website from `web/src/web-config.json` and packages the last build. It does not build: a mode-less jolly-roger build is empty. The app id is `appId` there, absent in the templates; pagurus derives one to try the app and refuses it for a release.
2. **No template code turns the service worker, the install prompt or the update notice off in the app**: the shell refuses the worker's script, and the page already carries on without one.
3. **A packaged app signs in as the website** (jolly-roger `main`, `core/connection/packaged-app.ts`): hosted sign-ins open in the user's browser (`systemBrowser` of @etherplay/connect 0.26) with `signingOrigin` set to `canonicalURL`. It lives at `main` because `remote.ts` does; it acts only where a wallet host is set, so from `with/hosted-account` down.
4. **The shell is believed on `http://127.0.0.1` only**: its marks are in the page's address, which on a website is whatever a link says.

## Steps

| step | home | what | done when |
|---|---|---|---|
| PK1 | template-svelte `main`, then jolly-roger `main` | the above, cascaded through template-svelte-tailwind, -blog, -shadcn and -docs to jolly-roger `main` | done 2026-12-28 |
| PK2 | - | jolly-roger's variants, template-commit-reveal, template-zk-game and the repositories below | goes with the cascade planned after the Sepolia demo (orchestrator:templates-without-hardhat); the notes below are for it |

## For PK2

- Merging into `with/hosted-account` (tried in a throwaway worktree) conflicts in `web/package.json` (take connect `^0.26.0`, and `@etherplay/dev-wallet-host` `^0.5.1` with it: an older host does not know the `system-browser` parameter), the lockfile, and the imports of `web/src/lib/context/core.ts` (keep both sides). It then type-checks, and the packaged build opened the live wallet host with the right origin.
- **To look at**: `with/push-notifications`, `with/messaging` and the games below give services `location.origin` as the app's origin (`context/app.ts`, `context/services.ts`). In a packaged app that is `http://127.0.0.1:<port>`, while the account's keys are the website's, so a service that checks one against the other may refuse. Not measured.

## Progress log

- 2026-12-28: PK1 pushed, every push a fast-forward: template-svelte `82fe1fe`, template-svelte-tailwind `46b5bde`, template-svelte-tailwind-blog `a07a780`, template-svelte-shadcn `ebd11e6`, template-svelte-docs `b0d8314`, jolly-roger `main` `a848aede`. Conflicts only in READMEs, lockfiles and jolly-roger's `package.json`. Each node's `verify`, `format:check`, templint and `offshoot tree check` green, CI green on each; the e2e of template-svelte (14) and jolly-roger (86). Reviewed once, two findings and one optional one taken (`URL.parse` in an old WebView, a README claim, decision 4).
- Tried on a Pixel 8a: template-svelte and an earlier jolly-roger build packaged (name, icon, no worker, no prompt). The sign-in from a packaged jolly-roger only in Chromium with a stand-in for the shell, up to the live wallet host; the same path was tried by hand to the end, with Google, from pagurus' `examples/hello-sign-in`.
