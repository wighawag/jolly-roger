---
title: "The production build drops app.css's `right: 0 !important` for the toaster, so toasts stand 24 px off the edge there"
slug: production-build-drops-sonner-right-0
type: observation
status: open
created: 2026-12-22
source: advance-race-and-toasts AR1, reading the built CSS and the computed style of a toast at jolly-roger `main`
---

`web/src/app.css` puts the toaster flush with the right edge (`[data-sonner-toaster][data-x-position='right'] {right: 0 !important}`) and rounds a toast only on its left. The built stylesheet has only svelte-sonner's own rule for that selector (`right: var(--offset-right)`, 24 px); ours is gone, `!important` and all, while the toast's radius rules beside it are there. So a built app shows toasts 24 px off the edge with two square corners. Not checked in a dev server. The likely cause, not verified: the CSS minifier merges two rules with the same selector and keeps the later one, ignoring `!important`. Left alone by AR1, which only rounds a toast fully in the other positions.
