# EC6's runs (plan `docs/plans/embedded-chain-fast-path.md`)

EC0's bench (`../../offline-click-to-board.mjs`, `../../matrix.sh`) on template-commit-reveal `main` 7e8f003e1, 150 cycles a run, slot 1 (port 4184), one run at a time, on telemaque, 2026-12-16. Each JSON's `summary.build` names its build.

- `indexer-off-*`, `indexer-on-*`: `matrix.sh`'s two builds, TCR as shipped (`PUBLIC_INDEXER_ENABLED` false, then true; with it true the board is `wake: 'on-demand'` with the optimistic overlay).
- `indexer-on-noopt-*`: indexer on, the overlay off (`placement/indexer/board.ts`: `params.optimistic === false` replaced by `true`).
- `indexer-on-eachhead-*`: indexer on, `wake: 'each-head'`, the overlay on.
- `indexer-on-eachhead-noopt-*`: both changes.
- `repeat/`: the four indexer-on builds again at 6x, to see run-to-run noise.

The variant builds were throwaway edits of that one file, never committed.
