---
title: "voxlings has no divergence list of its own, so its modified stem files are not checked"
slug: voxlings-has-no-divergence-list-of-its-own
type: observation
status: open
created: 2026-12-22
source: navbar-suites NB2, `offshoot tree check divergences` at voxlings
---

voxlings' `.offshoot-divergences` is template-commit-reveal `with/nft-identity-fuzd`'s byte for byte, and `offshoot tree check` says so ("this node has no list of its own yet and nothing here is checked"). It modifies stem files (`web/src/routes/offline/+page.svelte` and `+page.ts` among them) with no reason recorded. It needs a list of its own, as the other games have.
