#!/usr/bin/env bash
# EC0's matrix (plan `docs/plans/embedded-chain-fast-path.md`): the offline
# world's click to board in TCR, indexer off (TCR's default, the board read
# from the chain) and on (the board from `hostWorldIndexer`), desktop and at
# 6x CPU throttling, normal (one placement a cycle) and heavy (eight, two
# reveal chunks), 150 cycles each, one run at a time so runs do not share the
# CPU.
#
#   matrix.sh <tcr checkout> <out dir> [port] [cycles]
#
# It builds the app twice in the checkout (PUBLIC_INDEXER_ENABLED false, then
# true) unless <out dir> already holds that build from the same head, and copies each build into
# <out dir>, so `web/build` is left as the last one built. Port: a README
# slot's app port (default 4184, slot 1). A failed run does not stop the
# matrix: it is reported here and its JSON is missing.
set -euo pipefail
# Ctrl-C stops the matrix, not only the run in progress (each run cleans up).
trap 'exit 130' INT TERM

TCR="$(cd "$1" && pwd)"
OUT="$(mkdir -p "$2" && cd "$2" && pwd)"
PORT="${3:-4184}"
CYCLES="${4:-150}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

for indexer in false true; do
	name="indexer-$([ "$indexer" = true ] && echo on || echo off)"
	# A kept build is reused only if it was built from the checkout's head.
	if [ "$(cat "$OUT/build-$name/.head" 2>/dev/null)" != "$(git -C "$TCR" rev-parse HEAD)" ]; then
		(cd "$TCR/web" && PUBLIC_INDEXER_ENABLED="$indexer" PUBLIC_WALLET_HOST= PUBLIC_IMPERSONATE_ADDRESSES= \
			pnpm build localhost >"$OUT/build-$name.log" 2>&1)
		rm -rf "$OUT/build-$name"
		cp -r "$TCR/web/build" "$OUT/build-$name"
		git -C "$TCR" rev-parse HEAD >"$OUT/build-$name/.head"
	fi
done

for name in indexer-off indexer-on; do
	for throttle in 1 6; do
		for placements in 1 8; do
			label="$name-$([ "$throttle" = 1 ] && echo desktop || echo "${throttle}x")-${placements}p"
			rm -f "$OUT/$label.json" "$OUT/$label.json.failure.png"
			node "$HERE/offline-click-to-board.mjs" --app "$TCR" --build "$OUT/build-$name" --name "$name" \
				--port "$PORT" --cycles "$CYCLES" --throttle "$throttle" --placements "$placements" \
				--out "$OUT/$label.json" 2>&1 | grep -v '^Skipping host requirements' | tee "$OUT/$label.log" | grep -E '^\[bench\] [a-z]' || true
			[ -f "$OUT/$label.json" ] || echo "[matrix] $label FAILED, see $OUT/$label.log"
		done
	done
done
