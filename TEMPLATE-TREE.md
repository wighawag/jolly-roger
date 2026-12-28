# The template tree

This repository is one of a tree of templates, or a project made from one of them. Each template is a working project that adds one layer to the template above it, so a project made from any of them carries the layers of all the templates above. This page says which templates there are, what a project inherits from them, and how it takes their later improvements.

## The templates

```
template-svelte                        a static SvelteKit site that installs as an app, plain CSS
└─ template-svelte-tailwind            the same, styled with Tailwind
   ├─ template-svelte-tailwind-blog    adds a Markdown blog and its feed
   └─ template-svelte-shadcn           adds the shadcn-svelte UI kit
      ├─ template-svelte-docs          a documentation site rendered from a folder of Markdown
      └─ jolly-roger                   adds the onchain layer: contracts, a wallet connection, a local chain
         ├─ template-commit-reveal     simultaneous-turn onchain games (commit, then reveal)
         └─ template-zk-game           onchain games with hidden information, proven with Noir circuits
```

All of them are at `github.com/wighawag/<name>`. Two hold variants as branches, most of them described by a `README.<variant>.md` at the root of the branch:

- **jolly-roger**, whose `main` carries an indexer (state built from events, in a worker beside the direct reads, behind one switch, `PUBLIC_INDEXER_ENABLED`): `with/local-signer` (the app sends through a key it holds, which the account delegates to), `with/hosted-account` (on top of it, sign-in by email or OAuth), `with/embedded-chain` (a chain that runs in the tab), `with/push-notifications` (on top of `with/local-signer`, Web Push), `with/messaging` (on top of that, chat between accounts), `with/sync` (on top of `with/local-signer`, the account's data synced across devices, encrypted, through [waxdb](https://github.com/wighawag/waxdb)), `integration` (`with/local-signer`, `with/embedded-chain` and `with/sync` together), and `with/services` (`integration`, `with/hosted-account` and `with/messaging` together: every feature, and the services it needs).
- **template-commit-reveal**, which grows from jolly-roger's `integration` (its reference game reads its board through the indexer when the switch is on, off by default): `with/pixi-js` (a pixi renderer), `with/nft-identity` (a player is a token), `with/fuzd` (reveals sent with the page closed), their combinations `with/all` (pixi-js and nft-identity), `with/nft-identity-fuzd` and `with/fuzd-pixi`, then `with/services` (the reference game with jolly-roger's `with/services`, which it takes through `upstream/with/services`, a root fed from that branch) and `with/all-services` (`with/all`, `with/fuzd` and `with/services` together).

template-zk-game also grows from jolly-roger's `integration`.

## What a project inherits

- **The app's building blocks**, in `web/src/lib/core`: they do not know which app they are in, and take what they need as parameters. **The framework's adapters**, in `web/src/lib/kit`: the only place that imports SvelteKit's `$app/*` (its README says why). `web/src/lib/index.ts` composes the two into this app.
- **The conventions and the tests that hold them**: `AGENTS.md` states them (logic in `.ts` modules, components that only render, the framework boundary), and the boundary tests under `web/test/` fail when one is broken.
- **The build and the tooling**: the static build that runs under any path, the service worker, the dev layout, the root scripts (`pnpm start`, `pnpm verify`) and the CI that runs them.
- **The build as a native app**, for Android and Linux: `pnpm app build android`, after a build, packages the site with [pagurus](https://github.com/wighawag/pagurus). The name, icon and colour are those of `web/src/web-config.json`, and so is the app's id (`appId`), which a release needs and which must never change.
- From jolly-roger down, **the onchain layer**: the contracts package, the deploy scripts, the wallet connection and the local dev stack (`dev/README.md` there).

Inherited code is in most cases byte for byte the template's. Edit it for one project's convenience and every later update conflicts on it; a change that any project made from the same template would want belongs in that template, and comes back as an update.

## Starting a project

```bash
npm create offshoot@latest wighawag/<template> <your-app>
npm create offshoot@latest "wighawag/jolly-roger#with/local-signer" <your-app>     # a variant
```

[offshoot](https://github.com/wighawag/offshoot) copies the template into a new repository of your own, with the template's name replaced by yours, and remembers which template and which branch it came from (`.offshoot.json`). It refuses a name the template already uses for something else, since it could not tell the two apart in a later update: pick another.

## Taking the template's improvements

```bash
npx offshoot check      # is there something new?
npx offshoot update     # merge it
```

`update` is a real git merge, from a local `template` branch offshoot keeps for that purpose: what you never touched updates silently, and what both sides changed is an ordinary git conflict, resolved the way you resolve any other (`git merge --abort` backs out). It refuses to start on uncommitted changes. `npx offshoot eject` cuts the link for good.

## A repository that merges from its template directly

The templates themselves, and the sites and games built by cloning one, share git history with the template they grow from and merge from it with plain git, through a remote called `stem`. Such a repository is a node of the tree, and it carries a second page, [`TEMPLATE-TREE-NODE.md`](https://github.com/wighawag/template-svelte/blob/main/TEMPLATE-TREE-NODE.md): the words its files use (node, stem, omission, divergence), how it takes an update and the checks that hold it (`offshoot tree`). A project made with `npm create offshoot` is not one: it needs nothing from that page, and is made without it, without the two lists and without the test that checks them (`offshoot.config.json` leaves them out).
