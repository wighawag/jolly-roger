#!/bin/bash
set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# The deploy account must be funded on the node. The `local` network derives its
# (pre-funded) accounts from MNEMONIC, while the deploy signs with
# MNEMONIC_localhost, so a developer who sets only one of them in
# contracts/.env.local ends up funding one set of accounts and deploying from
# another - the run then dies with "Sender doesn't have enough funds". Pin BOTH
# here: exported shell env outranks every .env file in ldenv, which also keeps
# the run identical on every machine.
TEST_MNEMONIC="test test test test test test test test test test test junk"
export MNEMONIC="$TEST_MNEMONIC"
export MNEMONIC_localhost="$TEST_MNEMONIC"

# Ports are overridable so a run can step aside from anything else already on
# the machine, rather than killing it. E2E_RPC_PORT moves the chain, E2E_PORT
# moves the web server (read by playwright.config.ts and e2e/fixtures/test.ts).
RPC_PORT="${E2E_RPC_PORT:-8545}"
RPC_URL="http://127.0.0.1:${RPC_PORT}"
export E2E_RPC_PORT="$RPC_PORT"
export E2E_RPC_URL="$RPC_URL"

# The sign-in host this run serves, from @etherplay/dev-wallet-host: a
# development build of the popup the app opens for hosted sign-in, unfit for
# real accounts by construction and needing no key, no account and no network.
#
# `localhost` and not `127.0.0.1`, and it matters: the popup delivers its result
# by postMessage to the origin the APP declares, so the two spellings are two
# origins and a mismatch produces a sign-in that visibly completes and a result
# nobody receives. This one string is what the app is built with below.
WALLET_HOST_PORT="${E2E_WALLET_HOST_PORT:-50000}"
WALLET_HOST_URL="http://localhost:${WALLET_HOST_PORT}"
export E2E_WALLET_HOST_URL="$WALLET_HOST_URL"

# Point the deploy/export at that chain, and build the app against it. Exported
# shell env outranks every .env file in ldenv, so this beats the 8545 baked into
# .env.localhost without editing it.
export ETH_NODE_URI_localhost="$RPC_URL"
export PUBLIC_NODE_URL="$RPC_URL"
# Also the WALLET-facing url, which .env.localhost pins to 127.0.0.1:8545.
# Overriding PUBLIC_NODE_URL alone is not enough: this one is handed to the
# wallet as the chain's RPC, so leaving it at 8545 points part of the stack at
# whatever happens to be on that port - another project's chain, or nothing.
# Either way the run is not isolated, which is the whole purpose of
# E2E_RPC_PORT. Symptom when it goes wrong: reads return "0x" for contracts
# that were definitely just deployed.
export PUBLIC_CHAIN_INFO_NODE_URL="$RPC_URL"
# And the node a stale wallet nonce is checked against when the app has no RPC of
# its own: unused here, but never another project's node.
export PUBLIC_DEV_NODE_URL="$RPC_URL"

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# NONE OF THE DEV STACK'S OWN VALUES. `localup` never exports what it allocates
# (it writes .localup/env, which the throwaway worktree below does not have),
# but a shell may still carry one set by hand, and a process value outranks
# every file in ldenv. So the run starts without the tool's variables and
# without any name dev/ports.env declares, read from the file so that a branch
# adding a port changes nothing here: dev/ports.env's values then apply, and
# this script's own E2E_* ports where it passes them. DEV_CHAIN_ID is pinned
# below instead. Nor ldenv's own: LDENV_CONTEXT and MODE (set when this runs
# under an ldenv or ldrun with a mode, they would give that mode to every ldenv
# below, whose `-d localhost` yields to them) and LDENV_EXTRA_FILES (set in a
# shell, it replaces the packages' extra files).
unset DEV_NODE STATE_DIR DEV_SESSION LDENV_CONTEXT MODE LDENV_EXTRA_FILES
while IFS='=' read -r name _; do
    case "$name" in
        '' | \#*) ;;
        *) unset "$name" ;;
    esac
done < "$REPO_DIR/dev/ports.env"

# NO IMPERSONATED ACCOUNTS in the e2e run, for the build and the fixtures alike.
#
# PUBLIC_IMPERSONATE_ADDRESSES is the app's env: a dev convenience
# (web/.env.localhost) naming addresses the burner may act as on a hardhat node,
# with no key. The suites send from the burner's OWN generated accounts instead,
# funded once connected (web/e2e/fixtures/test.ts), and how many of them the
# suites may claim is test-only configuration in web/e2e/accounts.json. Pinned
# EMPTY here because exported shell env outranks every .env file in ldenv (the
# same precedence the RPC overrides above rely on), so .env.localhost's list
# cannot reach the build; the fixtures refuse to run if it is set.
export PUBLIC_IMPERSONATE_ADDRESSES=

# THE DEV CHAIN ID, pinned, for the same reason: a developer's
# contracts/.env.local may say DEV_CHAIN_ID=fresh (a new chain id on every node
# start, see dev/README.md), and exported shell env outranks it. Empty means 31337,
# so a default run is deterministic. E2E_DEV_CHAIN_ID runs on another id instead
# (`pnpm test:e2e:dev-chain-id`), and playwright.config.ts then runs only the
# suite written for it (e2e/tests/dev-chain-id.e2e.ts).
#
# THE REAL-WALLET RUN (`pnpm test:e2e:wallets`, E2E_REAL_WALLETS=1) is a mode of
# this script: the same worktree, deploy and build, but on a fresh-range id by
# default (the add-network test needs one), with purgatory in front of the node
# as in the dev stack, and the node handed to the tests, which replace it (see
# web/e2e/wallets/). playwright.config.ts then runs only the `real-wallets`
# project.
REAL_WALLETS="${E2E_REAL_WALLETS:-}"
export E2E_REAL_WALLETS="$REAL_WALLETS"
if [ -n "$REAL_WALLETS" ]; then
    E2E_DEV_CHAIN_ID="${E2E_DEV_CHAIN_ID:-313370000000001}"
fi
export E2E_DEV_CHAIN_ID="${E2E_DEV_CHAIN_ID:-}"
export DEV_CHAIN_ID="$E2E_DEV_CHAIN_ID"

# A run happens in a THROWAWAY GIT WORKTREE, never in the developer's checkout.
#
# The suite needs to compile, deploy to its own chain, export the deployment and
# build the app - and every one of those steps writes a file that a `pnpm start`
# session is also using:
#
#   contracts/generated        rewritten by `compile`; `deploy:watch` watches it
#                              and reacts by deploying to ITS chain
#   contracts/deployments/*    the deployment records, keyed by chain
#   web/src/lib/deployments.ts the exported addresses the app is built against,
#                              hot-reloaded by a running dev server
#   web/build                  the built app
#
# Sharing them means the two runs corrupt each other. The e2e run's records
# describe a chain that is deleted at exit, so a dev server left holding them
# points at contracts that no longer exist; and because the records carry that
# chain's genesis hash, the developer's next deploy sees a mismatch, wipes them
# and redeploys, discarding the deployment they had. In the other direction the
# dev session's deploy:watch rewrites the records and the exported module in the
# middle of this run, and the app gets built against ITS chain - which shows up,
# several tests deep, as "Failed to load messages" and reads returning "0x".
#
# A separate worktree removes the whole class of problem at once, without the
# app or the contracts config needing to know that e2e exists.
WORKTREE_DIR="${E2E_WORKTREE_DIR:-${TMPDIR:-/tmp}/$(basename "$REPO_DIR")-e2e-worktree}"
CONTRACTS_DIR="$WORKTREE_DIR/contracts"
WEB_DIR="$WORKTREE_DIR/web"

# Track the node for cleanup.
#
# NODE_PGID, not just NODE_PID: `pnpm run node:local` is a wrapper, and the real
# hardhat process is its child (in other repos the chain is longer still, e.g.
# `sh -c` -> `ldenv` -> `hardhat`). Killing the wrapper alone leaves the actual
# node orphaned - it keeps the port bound, and keeps the script's stdout open,
# so anything reading that output hangs long after the tests have finished. In
# CI that burns the job timeout instead of reporting the result.
NODE_PID=""
NODE_PGID=""
# Named after the REPO, like WORKTREE_DIR below, because this template is the
# root of a tree of variants that are checked out side by side. A fixed name
# means every one of them writes its chain's log over every other one's, so the
# log consulted after a failure belongs to whichever repo ran last - which is
# the opposite of what it is for, and worthless the moment two runs overlap.
NODE_LOG="${TMPDIR:-/tmp}/$(basename "$REPO_DIR")-e2e-node.log"

# Same treatment for the sign-in host, and for the same reason: `pnpm
# wallet-host` is a wrapper and the server is its child.
WALLET_HOST_PID=""
WALLET_HOST_PGID=""
WALLET_HOST_LOG="${TMPDIR:-/tmp}/jolly-roger-e2e-wallet-host.log"

# The faucet the app's "Get ETH" calls (faucet-server, as a LAN box runs it),
# so a test can start from an EMPTY burner and fund it the way a player does.
# Its own port, not the dev stack's 34010, so a `pnpm start` session's faucet
# is never mistaken for this run's. Built into the app as PUBLIC_FAUCET_API.
FAUCET_PORT="${E2E_FAUCET_PORT:-34110}"
FAUCET_URL="http://127.0.0.1:${FAUCET_PORT}"
export E2E_FAUCET_URL="$FAUCET_URL"
export PUBLIC_FAUCET_API="$FAUCET_URL"
export PUBLIC_FAUCET_LINK="$FAUCET_URL"
FAUCET_PGID=""
FAUCET_CWD=""
FAUCET_LOG="${TMPDIR:-/tmp}/$(basename "$REPO_DIR")-e2e-faucet.log"

# The notifier (`with/push-notifications`, web/notifier/serve.ts): the push
# server (RECORDING: a push is kept and listed at /recorded, never sent to a
# browser push service), `etherfold run` of the subject's processor and the trigger
# service, in one process group. Their own ports, not the dev stack's 34005,
# 34002 and 34006. The app is built against them (PUBLIC_*), and the suite
# reads the recorded pushes and checks registrations with the token.
NOTIFIER_PUSH_PORT="${E2E_NOTIFIER_PUSH_PORT:-34105}"
NOTIFIER_INDEXER_PORT="${E2E_NOTIFIER_INDEXER_PORT:-34102}"
NOTIFIER_TRIGGERS_PORT="${E2E_NOTIFIER_TRIGGERS_PORT:-34106}"
export E2E_PUSH_SERVER="http://127.0.0.1:${NOTIFIER_PUSH_PORT}"
export E2E_PUSH_TOKEN="e2e-notifier-token"
export PUBLIC_PUSH_SERVER="${E2E_PUSH_SERVER}/api"
# the trigger service's API root for this app: one service hosts several
# apps, each under its name, the notifier's subject's (web/notifier/subject.mjs)
NOTIFIER_APP="$(node -e 'import(process.argv[1]).then(({subject}) => process.stdout.write(subject.app))' "$REPO_DIR/web/notifier/subject.mjs")"
export PUBLIC_NOTIFIER="http://127.0.0.1:${NOTIFIER_TRIGGERS_PORT}/${NOTIFIER_APP}"
# missiv (`with/messaging`), started with them: its own port (the dev stack's is
# 34007), a direct message pushed through the recording push server with
# missiv's own token. The app is built against it (PUBLIC_MISSIV).
NOTIFIER_MISSIV_PORT="${E2E_MISSIV_PORT:-34107}"
export E2E_MISSIV="http://127.0.0.1:${NOTIFIER_MISSIV_PORT}"
export E2E_MISSIV_PUSH_TOKEN="e2e-missiv-token"
export PUBLIC_MISSIV="$E2E_MISSIV"
NOTIFIER_PGID=""
NOTIFIER_DATA_DIR=""
NOTIFIER_LOG="${TMPDIR:-/tmp}/$(basename "$REPO_DIR")-e2e-notifier.log"
# The real-wallet run's own processes (see REAL_WALLETS above): purgatory, and
# a file listing the process group of the node that is running now (the first,
# then each one a test starts in its place; a test that stops one takes it off),
# so cleanup stops whichever one is running at the end and nothing else.
# The node's port: purgatory takes RPC_PORT, which is what the wallet, the app
# and the deploy talk to.
NODE_PORT="$RPC_PORT"
PURGATORY_PGID=""
PURGATORY_PID=""
PURGATORY_LOG="${TMPDIR:-/tmp}/$(basename "$REPO_DIR")-e2e-purgatory.log"
RUN_STATE_DIR=""
if [ -n "$REAL_WALLETS" ]; then
    NODE_PORT="${E2E_NODE_PORT:-$((RPC_PORT + 1))}"
    RUN_STATE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/$(basename "$REPO_DIR")-e2e-wallets.XXXXXX")"
    export E2E_NODE_PORT="$NODE_PORT"
    export E2E_NODE_LOG="$NODE_LOG"
    export E2E_NODE_PGID_FILE="$RUN_STATE_DIR/node.pgids"
    export E2E_RUN_STATE_DIR="$RUN_STATE_DIR"
    : >"$E2E_NODE_PGID_FILE"
fi

# The process group of a background child started with `setsid`, never this
# script's own (see the note where the node is started).
process_group_of() { # <pid>
    local own pgid
    own="$(ps -o pgid= -p $$ 2>/dev/null | tr -d ' ')"
    for _ in $(seq 1 25); do
        pgid="$(ps -o pgid= -p "$1" 2>/dev/null | tr -d ' ')"
        [ -n "$pgid" ] && [ "$pgid" != "$own" ] && break
        sleep 0.2
    done
    if [ -n "$pgid" ] && [ "$pgid" != "$own" ]; then echo "$pgid"; fi
}

stop_group() { # <pgid>
    kill -- "-$1" 2>/dev/null || true
    sleep 1
    kill -9 -- "-$1" 2>/dev/null || true
}

# Cleanup function to kill background processes
#
# Only ever stops what THIS run started. Port 8545 (and 4173) may belong to a
# node or server the developer is using for something else, and blanket
# `lsof -ti:<port> | xargs kill -9` / `pkill -f hardhat` would take those down
# too - including another project's chain, mid-session.
cleanup() {
    echo -e "\n${YELLOW}🧹 Cleaning up...${NC}"

    # Kill the Hardhat node if we started it - the whole process group, so no
    # wrapper's child outlives the run. `setsid` below put it in its own group,
    # so this cannot reach anything we did not start.
    # In the real-wallet run only while the tests have not stopped it already
    # (it is then off their list), so a group id since reused is never hit.
    if [ -n "$NODE_PGID" ] && { [ -z "$REAL_WALLETS" ] ||
        grep -qx "$NODE_PGID" "${E2E_NODE_PGID_FILE:-/dev/null}" 2>/dev/null; }; then
        echo "Stopping the Hardhat node this run started (PGID: $NODE_PGID)..."
        kill -- "-$NODE_PGID" 2>/dev/null || true
        sleep 1
        kill -9 -- "-$NODE_PGID" 2>/dev/null || true
    elif [ -z "$NODE_PGID" ] && [ -n "$NODE_PID" ]; then
        # Fell back to a bare PID (process group could not be resolved).
        echo "Stopping the Hardhat node this run started (PID: $NODE_PID)..."
        kill "$NODE_PID" 2>/dev/null || true
        sleep 1
        kill -9 "$NODE_PID" 2>/dev/null || true
    fi

    # The sign-in host, if we started it. Same rule as the node: only what this
    # run started, by process group, never by port.
    if [ -n "$WALLET_HOST_PGID" ]; then
        echo "Stopping the sign-in host this run started (PGID: $WALLET_HOST_PGID)..."
        kill -- "-$WALLET_HOST_PGID" 2>/dev/null || true
        sleep 1
        kill -9 -- "-$WALLET_HOST_PGID" 2>/dev/null || true
    elif [ -n "$WALLET_HOST_PID" ]; then
        echo "Stopping the sign-in host this run started (PID: $WALLET_HOST_PID)..."
        kill "$WALLET_HOST_PID" 2>/dev/null || true
        sleep 1
        kill -9 "$WALLET_HOST_PID" 2>/dev/null || true
    fi

    if [ -n "$FAUCET_PGID" ]; then
        echo "Stopping the faucet this run started (PGID: $FAUCET_PGID)..."
        kill -- "-$FAUCET_PGID" 2>/dev/null || true
        sleep 1
        kill -9 -- "-$FAUCET_PGID" 2>/dev/null || true
    fi
    [ -n "$FAUCET_CWD" ] && rm -rf "$FAUCET_CWD"
    if [ -n "$NOTIFIER_PGID" ]; then
        echo "Stopping the notifier this run started (PGID: $NOTIFIER_PGID)..."
        kill -- "-$NOTIFIER_PGID" 2>/dev/null || true
        sleep 1
        kill -9 -- "-$NOTIFIER_PGID" 2>/dev/null || true
    fi
    [ -n "$NOTIFIER_DATA_DIR" ] && rm -rf "$NOTIFIER_DATA_DIR"
    # The real-wallet run: the nodes its tests started, then purgatory and the
    # run's state (purgatory's db, the persistent node's state).
    if [ -n "$REAL_WALLETS" ]; then
        if [ -s "${E2E_NODE_PGID_FILE:-}" ]; then
            while read -r pgid; do
                [ -n "$pgid" ] && [ "$pgid" != "$NODE_PGID" ] && stop_group "$pgid"
            done <"$E2E_NODE_PGID_FILE"
        fi
        if [ -n "$PURGATORY_PGID" ]; then
            echo "Stopping purgatory (PGID: $PURGATORY_PGID)..."
            stop_group "$PURGATORY_PGID"
        elif [ -n "$PURGATORY_PID" ]; then
            echo "Stopping purgatory (PID: $PURGATORY_PID)..."
            kill "$PURGATORY_PID" 2>/dev/null || true
            sleep 1
            kill -9 "$PURGATORY_PID" 2>/dev/null || true
        fi
        [ -n "$RUN_STATE_DIR" ] && rm -rf "$RUN_STATE_DIR"
    fi

    # The preview server is started and stopped by Playwright's `webServer`, so
    # it is not ours to kill.

    # Rescue the report and traces before the worktree goes: they are written
    # inside it, and they are exactly what a failed run is consulted for. They
    # land where a developer expects them, in the real checkout.
    for artifact in playwright-report test-results; do
        if [ -d "$WEB_DIR/$artifact" ]; then
            rm -rf "${REPO_DIR:?}/web/$artifact"
            cp -r "$WEB_DIR/$artifact" "$REPO_DIR/web/$artifact"
        fi
    done

    if [ -d "$WORKTREE_DIR" ]; then
        if [ -n "${E2E_KEEP_WORKTREE:-}" ]; then
            echo -e "${YELLOW}Keeping the worktree: ${WORKTREE_DIR}${NC}"
            echo -e "${YELLOW}  Remove it with: git worktree remove --force ${WORKTREE_DIR}${NC}"
        else
            echo "Removing the e2e worktree..."
            git -C "$REPO_DIR" worktree remove --force "$WORKTREE_DIR" >/dev/null 2>&1 ||
                rm -rf "$WORKTREE_DIR"
            git -C "$REPO_DIR" worktree prune >/dev/null 2>&1 || true
        fi
    fi

    echo -e "${GREEN}✓ Cleanup complete${NC}"
}

# Set up trap to ensure cleanup runs on exit (success or failure)
trap cleanup EXIT

echo -e "${GREEN}🚀 Starting E2E test setup...${NC}\n"

echo -e "${GREEN}🌳 Creating the e2e worktree at ${WORKTREE_DIR}...${NC}"

if ! git -C "$REPO_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo -e "${RED}✗ ${REPO_DIR} is not a git checkout.${NC}"
    echo -e "${RED}  The suite runs in a git worktree so it cannot collide with a${NC}"
    echo -e "${RED}  dev session's deployments and generated files.${NC}"
    exit 1
fi

# Anything left by an interrupted run: the worktree is disposable by design, so
# it is always rebuilt rather than reused (a stale one would test stale code).
git -C "$REPO_DIR" worktree remove --force "$WORKTREE_DIR" >/dev/null 2>&1 || true
rm -rf "$WORKTREE_DIR"
git -C "$REPO_DIR" worktree prune >/dev/null 2>&1 || true

# Detached: the branch is checked out in the developer's tree, and git refuses
# to have it in two worktrees at once.
git -C "$REPO_DIR" worktree add --detach "$WORKTREE_DIR" HEAD >/dev/null

# HEAD is not what the developer is looking at. Tests must run against the
# WORKING TREE - uncommitted work is the normal case, and a suite that quietly
# tested the last commit instead would be worse than no suite. Two transfers,
# because git tracks the two kinds of change differently.
UNCOMMITTED_PATCH="$(mktemp)"
git -C "$REPO_DIR" diff HEAD --binary >"$UNCOMMITTED_PATCH"
if [ -s "$UNCOMMITTED_PATCH" ]; then
    echo "  Applying uncommitted changes..."
    if ! git -C "$WORKTREE_DIR" apply "$UNCOMMITTED_PATCH"; then
        echo -e "${RED}✗ Could not apply the working tree's changes to the worktree.${NC}"
        rm -f "$UNCOMMITTED_PATCH"
        exit 1
    fi
fi
rm -f "$UNCOMMITTED_PATCH"

# Untracked but not ignored: a new source file that has not been `git add`ed yet
# is still part of what is being tested.
if [ -n "$(git -C "$REPO_DIR" ls-files --others --exclude-standard)" ]; then
    echo "  Copying untracked files..."
    (cd "$REPO_DIR" && git ls-files --others --exclude-standard -z |
        tar --null --files-from - --create --file -) |
        tar --extract --file - --directory "$WORKTREE_DIR"
fi

# Ignored, and still inputs: local env overrides (the run pins the variables it
# cares about, but the rest of a developer's configuration should still apply)
# and the PWA icons, which are generated by `pnpm install`'s prepare script and
# so are absent from a fresh worktree.
while IFS= read -r -d '' env_file; do
    target="$WORKTREE_DIR/${env_file#"$REPO_DIR"/}"
    mkdir -p "$(dirname "$target")"
    cp "$env_file" "$target"
done < <(find "$REPO_DIR" -maxdepth 2 -name '.env*.local' -not -path '*/node_modules/*' -print0)

# No pnpm in this worktree installs anything by itself: before a `pnpm run`,
# pnpm 11 checks the workspace's dependencies (verifyDepsBeforeRun) and, finding
# this worktree's manifests newer than the install, installs, through the
# node_modules links made below, INTO THE MAIN CHECKOUT'S node_modules, which it
# leaves broken (measured: the web build then resolves nothing).
export pnpm_config_verify_deps_before_run=false

if [ -d "$REPO_DIR/web/static/pwa" ]; then
    cp -r "$REPO_DIR/web/static/pwa" "$WEB_DIR/static/pwa"
else
    (cd "$WEB_DIR" && pnpm generate-pwa-icons)
fi

# Dependencies are LINKED, not installed again: the worktree is the same commit
# with the same lockfile, so a second install would spend a minute reproducing
# a tree that already exists. pnpm's layout survives this - every link inside
# node_modules is relative to its real path, which is still the main checkout.
for pkg in . web contracts; do
    if [ ! -d "$REPO_DIR/$pkg/node_modules" ]; then
        echo -e "${RED}✗ ${REPO_DIR}/$pkg/node_modules is missing. Run pnpm i first.${NC}"
        exit 1
    fi
done
ln -s "$REPO_DIR/node_modules" "$WORKTREE_DIR/node_modules"
ln -s "$REPO_DIR/contracts/node_modules" "$WORKTREE_DIR/contracts/node_modules"

# EXCEPT the one package the worktree itself provides. When the web workspace
# depends on the contracts package (`workspace:*`, as it does wherever the app
# imports deploy scripts or artifacts from it, e.g. an offline world that
# deploys in the browser), its link is `../../contracts` relative to its REAL
# path. Through a linked web/node_modules that is the MAIN checkout's
# contracts, so the app would import whatever `dist` was last built there
# rather than the code under test: a contract mutation that was only compiled
# then passed an in-browser e2e it should have failed.
#
# So web/node_modules is a real directory of per-entry links into the main
# one, with the contracts package pointed at the worktree's own `contracts`
# (whose `dist` is built after the compile below). The main checkout's
# node_modules are only read, never modified. `.vite` is left out so the
# build's cache stays in the worktree.
CONTRACTS_PKG="$(node -e 'process.stdout.write(require(process.argv[1]).name)' "$CONTRACTS_DIR/package.json")"
link_entries() { # <from dir> <to dir> <entry to leave out>
    mkdir -p "$2"
    for entry in "$1"/* "$1"/.[!.]*; do
        [ -e "$entry" ] || [ -L "$entry" ] || continue
        name="$(basename "$entry")"
        [ "$name" = "$3" ] || [ "$name" = ".vite" ] && continue
        ln -s "$entry" "$2/$name"
    done
}
if [ -L "$REPO_DIR/web/node_modules/$CONTRACTS_PKG" ]; then
    if [[ "$CONTRACTS_PKG" == */* ]]; then
        # Scoped: the scope directory has to be real as well.
        SCOPE="${CONTRACTS_PKG%%/*}"
        link_entries "$REPO_DIR/web/node_modules" "$WEB_DIR/node_modules" "$SCOPE"
        link_entries "$REPO_DIR/web/node_modules/$SCOPE" "$WEB_DIR/node_modules/$SCOPE" "${CONTRACTS_PKG#*/}"
    else
        link_entries "$REPO_DIR/web/node_modules" "$WEB_DIR/node_modules" "$CONTRACTS_PKG"
    fi
    ln -s "$CONTRACTS_DIR" "$WEB_DIR/node_modules/$CONTRACTS_PKG"
    if [ "$(cd "$WEB_DIR/node_modules/$CONTRACTS_PKG" && pwd -P)" != "$(cd "$CONTRACTS_DIR" && pwd -P)" ]; then
        echo -e "${RED}✗ web resolves ${CONTRACTS_PKG} outside the worktree.${NC}"
        exit 1
    fi
else
    # The web app does not depend on the contracts package: nothing to redirect.
    ln -s "$REPO_DIR/web/node_modules" "$WEB_DIR/node_modules"
fi

# What an APP builds in its main checkout and needs (a workspace
# package's gitignored `dist`, say), as the root package.json's
# "e2e": {"linkBuilt": [...]} declares it: nothing for this template. A path
# not built fails the run here, naming it, rather than as an import deep in the
# build. The reasoning, and why it is a declared list, is in the script.
node "$REPO_DIR/scripts/e2e-link-built.mjs" "$REPO_DIR" "$WORKTREE_DIR"

echo -e "${GREEN}✓ Worktree ready${NC}"

# Nothing is pre-killed: whatever is on these ports may not be ours (see
# cleanup above). An already-running node is reused instead.

node_is_up() {
    curl -s -X POST "$RPC_URL" \
        -H "Content-Type: application/json" \
        -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' \
        >/dev/null 2>&1
}

# A JSON-RPC RESULT from <url>, not merely an answer: purgatory answers while
# the node behind it is still starting, with an error.
rpc_answers() { # <url>
    curl -s -X POST "$1" \
        -H "Content-Type: application/json" \
        -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' \
        2>/dev/null | grep -q '"result"'
}

# Check if node is already running. Not in the real-wallet run, whose tests
# replace the node: one this run did not start is not theirs to stop.
if [ -n "$REAL_WALLETS" ] && { node_is_up || rpc_answers "http://127.0.0.1:${NODE_PORT}"; }; then
    echo -e "${RED}✗ Something already answers on ${RPC_URL} or on port ${NODE_PORT}.${NC}"
    echo -e "${RED}  The real-wallet run starts its own node and purgatory;${NC}"
    echo -e "${RED}  set E2E_RPC_PORT (and E2E_NODE_PORT) to free ports.${NC}"
    exit 1
elif node_is_up; then
    echo -e "${YELLOW}⚠ A node is already listening on ${RPC_URL}; reusing it.${NC}"
    echo -e "${YELLOW}  It must be a dev chain with the standard test accounts funded.${NC}"
    echo -e "${YELLOW}  Set E2E_RPC_PORT to use a different port instead.${NC}"
else
    echo -e "${GREEN}📦 Starting Hardhat node on ${RPC_URL}...${NC}"
    cd "$CONTRACTS_DIR"
    # The port goes in as PORT_NODE, which `node:local` reads (@@PORT_NODE):
    # otherwise the node binds dev/ports.env's port while everything else
    # follows E2E_RPC_PORT. Not as an appended --port, which hardhat would get
    # twice.
    # `setsid` gives the node its own process group, so cleanup can kill the
    # whole tree (wrapper + real hardhat process) without the group ever
    # containing this script.
    #
    # Its output goes to a log rather than the console: the chain's block spam
    # interleaves with the test report, and on shutdown the node's own pnpm
    # wrapper prints "ELIFECYCLE Command failed" as it is killed - which reads
    # like the run failed even when every test passed and the script exits 0.
    PORT_NODE="$NODE_PORT" setsid pnpm run node:local >"$NODE_LOG" 2>&1 &
    NODE_PID=$!

    # Resolve the group the node actually landed in. Guard against ever
    # matching this script's own group: killing that would take the run down.
    #
    # WAIT FOR A GROUP THAT IS NOT OURS, not merely for an answer. Until the
    # background child has actually run `setsid`, it is still in THIS script's
    # group and `ps` says so; taking that first answer meant the guard below
    # blanked it, cleanup fell back to killing the bare pnpm wrapper, and the
    # real Hardhat process outlived the run. The next run then found a node on
    # the port and reused a chain full of the last run's state, which failed
    # timing-sensitive tests for as long as it lived. It happens on a loaded
    # machine, which is when the child is slowest to get there.
    OWN_PGID="$(ps -o pgid= -p $$ 2>/dev/null | tr -d ' ')"
    for _ in $(seq 1 25); do
        NODE_PGID="$(ps -o pgid= -p "$NODE_PID" 2>/dev/null | tr -d ' ')"
        [ -n "$NODE_PGID" ] && [ "$NODE_PGID" != "$OWN_PGID" ] && break
        sleep 0.2
    done
    if [ -z "$NODE_PGID" ] || [ "$NODE_PGID" = "$OWN_PGID" ]; then
        NODE_PGID=""
    fi

    # The real-wallet run: purgatory in front of the node, as in the dev stack
    # (the node-swap test replaces the node behind it). Its db in the run's
    # own state directory, removed at exit; its log beside the node's, kept.
    if [ -n "$REAL_WALLETS" ]; then
        # Listed first, so an interruption from here on still stops it.
        [ -n "$NODE_PGID" ] && echo "$NODE_PGID" >"$E2E_NODE_PGID_FILE"
        echo -e "${GREEN}📦 Starting purgatory on ${RPC_URL} in front of the node on ${NODE_PORT}...${NC}"
        PORT_RPC="$RPC_PORT" PORT_NODE="$NODE_PORT" STATE_DIR="$RUN_STATE_DIR" \
            setsid pnpm run node:purgatory >"$PURGATORY_LOG" 2>&1 &
        PURGATORY_PID=$!
        PURGATORY_PGID="$(process_group_of "$PURGATORY_PID")"
        export E2E_NODE_PGID="$NODE_PGID"
    fi

    # Wait for node to be ready
    echo "Waiting for Hardhat node to be ready..."
    for i in {1..30}; do
        if rpc_answers "$RPC_URL"; then
            echo -e "${GREEN}✓ Hardhat node is ready${NC}"
            break
        fi
        if [ $i -eq 30 ]; then
            echo -e "${RED}✗ Hardhat node failed to start${NC}"
            echo -e "${RED}  Node output: ${NODE_LOG}${NC}"
            tail -20 "$NODE_LOG" 2>/dev/null || true
            if [ -n "$REAL_WALLETS" ]; then
                echo -e "${RED}  (or purgatory in front of it) Purgatory output: ${PURGATORY_LOG}${NC}"
                tail -20 "$PURGATORY_LOG" 2>/dev/null || true
            fi
            exit 1
        fi
        sleep 1
    done
fi

# The sign-in host, started the same way and under the same rule: nothing is
# pre-killed, and an already-running one is reused, because that port may be a
# host the developer is using for something else.
wallet_host_is_up() {
    curl -sf "${WALLET_HOST_URL}/login/" >/dev/null 2>&1
}

if wallet_host_is_up; then
    echo -e "${YELLOW}⚠ A sign-in host is already listening on ${WALLET_HOST_URL}; reusing it.${NC}"
else
    echo -e "\n${GREEN}🔐 Starting the sign-in host on ${WALLET_HOST_URL}...${NC}"
    cd "$WEB_DIR"
    # Output to a log for the same reason the node's is: its startup banner and
    # the pnpm wrapper's death rattle otherwise interleave with the test report.
    # The banner is worth reading when a sign-in fails to deliver, since it
    # names the exact origin the app must have been built with.
    PORT_WALLET_HOST="$WALLET_HOST_PORT" setsid pnpm wallet-host >"$WALLET_HOST_LOG" 2>&1 &
    WALLET_HOST_PID=$!

    OWN_PGID="$(ps -o pgid= -p $$ 2>/dev/null | tr -d ' ')"
    for _ in 1 2 3 4 5; do
        WALLET_HOST_PGID="$(ps -o pgid= -p "$WALLET_HOST_PID" 2>/dev/null | tr -d ' ')"
        [ -n "$WALLET_HOST_PGID" ] && break
        sleep 0.2
    done
    if [ -z "$WALLET_HOST_PGID" ] || [ "$WALLET_HOST_PGID" = "$OWN_PGID" ]; then
        WALLET_HOST_PGID=""
    fi

    echo "Waiting for the sign-in host to be ready..."
    for i in {1..30}; do
        if wallet_host_is_up; then
            echo -e "${GREEN}✓ Sign-in host is ready${NC}"
            break
        fi
        if [ $i -eq 30 ]; then
            echo -e "${RED}✗ Sign-in host failed to start${NC}"
            echo -e "${RED}  Host output: ${WALLET_HOST_LOG}${NC}"
            tail -20 "$WALLET_HOST_LOG" 2>/dev/null || true
            exit 1
        fi
        sleep 1
    done
fi

# Start the faucet, paying from account 0 of the test mnemonic (as a LAN box's
# does), for whatever chain the node is. Never reused: a faucet already on the
# port may pay on another chain, and then "Get ETH" fails for no visible reason.
if curl -s -o /dev/null "$FAUCET_URL" 2>/dev/null; then
    echo -e "${RED}✗ Something already answers on ${FAUCET_URL}.${NC}"
    echo -e "${RED}  Set E2E_FAUCET_PORT to use a different port.${NC}"
    exit 1
fi
CHAIN_ID="$(curl -s -X POST "$RPC_URL" -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' |
    node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>process.stdout.write(String(Number(JSON.parse(s).result))))')"
echo -e "${GREEN}🚰 Starting the faucet on ${FAUCET_URL} (chain ${CHAIN_ID})...${NC}"
# From an empty directory, so it reads no .env (contracts/.env names a chain
# on a fixed port); everything it needs is given here.
FAUCET_CWD="$(mktemp -d)"
setsid env -C "$FAUCET_CWD" \
    FAUCET_PRIVATE_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" \
    "CHAIN_${CHAIN_ID}=1000000000000000000:${RPC_URL}" \
    CORS_ORIGINS='*' \
    "$CONTRACTS_DIR/node_modules/.bin/faucet" --no-captcha --port "$FAUCET_PORT" --host 127.0.0.1 \
    >"$FAUCET_LOG" 2>&1 &
FAUCET_PID=$!
for _ in $(seq 1 25); do
    FAUCET_PGID="$(ps -o pgid= -p "$FAUCET_PID" 2>/dev/null | tr -d ' ')"
    [ -n "$FAUCET_PGID" ] && [ "$FAUCET_PGID" != "$(ps -o pgid= -p $$ | tr -d ' ')" ] && break
    FAUCET_PGID=""
    sleep 0.2
done
if [ -z "$FAUCET_PGID" ]; then
    echo -e "${RED}✗ Could not find the faucet's process group; stopping.${NC}"
    kill "$FAUCET_PID" 2>/dev/null || true
    exit 1
fi
for i in {1..30}; do
    if curl -s -o /dev/null "$FAUCET_URL"; then
        echo -e "${GREEN}✓ Faucet is ready${NC}"
        break
    fi
    if [ $i -eq 30 ]; then
        echo -e "${RED}✗ The faucet failed to start: ${FAUCET_LOG}${NC}"
        tail -20 "$FAUCET_LOG" 2>/dev/null || true
        exit 1
    fi
    sleep 1
done

# Compile contracts
echo -e "\n${GREEN}📋 Compiling contracts...${NC}"
cd "$CONTRACTS_DIR"
pnpm compile

# Build the WORKTREE's contracts package: its exports (deploy scripts, rocketh
# config, artifacts) resolve into `dist`, which a fresh worktree does not have,
# and it must come from the artifacts just compiled. `tsc` and not
# `pnpm typescript`, which also type-checks the tests.
echo -e "\n${GREEN}📋 Building the contracts package...${NC}"
pnpm exec tsc

# Deploy contracts
#
# --no-compile: the step above just compiled, with the DEFAULT build profile.
# Without the flag the deploy task compiles again with the `production` profile
# instead, so every run pays for two full compiles and deploys bytecode that is
# not the bytecode just built.
echo -e "\n${GREEN}📋 Deploying contracts to localhost...${NC}"
cd "$CONTRACTS_DIR"
pnpm run deploy localhost --skip-prompts --no-compile

# Export deployments
echo -e "\n${GREEN}📋 Exporting deployments...${NC}"
cd "$CONTRACTS_DIR"
if [ -n "$REAL_WALLETS" ]; then
    # Named as the dev stack names a fresh-id chain ("<project> (dev) <time>",
    # contracts/scripts/export-dev.ts): the add-network test asserts that the
    # wallet is offered that name.
    pnpm exec tsx scripts/export-dev.ts -e localhost --ts ../web/src/lib/deployments.ts
else
    pnpm export localhost --ts ../web/src/lib/deployments.ts
fi
echo -e "${GREEN}✓ Contracts deployed and exported${NC}"

echo -e "\n${GREEN}🔔 Starting the notifier (push server, indexer, trigger service, missiv)...${NC}"
for port in "$NOTIFIER_PUSH_PORT" "$NOTIFIER_INDEXER_PORT" "$NOTIFIER_TRIGGERS_PORT" "$NOTIFIER_MISSIV_PORT"; do
    if curl -s -o /dev/null "http://127.0.0.1:${port}" 2>/dev/null; then
        echo -e "${RED}✗ Something already answers on port ${port}.${NC}"
        echo -e "${RED}  Set E2E_NOTIFIER_PUSH_PORT, E2E_NOTIFIER_INDEXER_PORT, E2E_NOTIFIER_TRIGGERS_PORT or E2E_MISSIV_PORT.${NC}"
        exit 1
    fi
done
cd "$WEB_DIR"
# the run's own node: build.mjs waits for the deployment of the chain
# NOTIFIER_RPC_URL runs, which a value left in the shell must not name
NOTIFIER_RPC_URL="$RPC_URL" node notifier/build.mjs localhost
# a throwaway VAPID pair: the suite stubs the browser's subscription and the
# push server records instead of sending, so no push service ever sees it
VAPID_KEYS="$(node -e '
  const {generateKeyPairSync} = require("node:crypto");
  const jwk = generateKeyPairSync("ec", {namedCurve: "prime256v1"}).privateKey.export({format: "jwk"});
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  console.log(point.toString("base64url") + " " + jwk.d);
')"
export PUBLIC_VAPID_PUBLIC_KEY="${VAPID_KEYS% *}"
NOTIFIER_DATA_DIR="$(mktemp -d)"
setsid env \
    NOTIFIER_HOST=127.0.0.1 \
    NOTIFIER_APP_ORIGIN="http://localhost:${E2E_PORT:-4173}" \
    NOTIFIER_RPC_URL="$RPC_URL" \
    NOTIFIER_PUSH_PORT="$NOTIFIER_PUSH_PORT" \
    NOTIFIER_INDEXER_PORT="$NOTIFIER_INDEXER_PORT" \
    NOTIFIER_TRIGGERS_PORT="$NOTIFIER_TRIGGERS_PORT" \
    NOTIFIER_MISSIV_PORT="$NOTIFIER_MISSIV_PORT" \
    NOTIFIER_MISSIV_PUSH_TOKEN="$E2E_MISSIV_PUSH_TOKEN" \
    NOTIFIER_DATA="$NOTIFIER_DATA_DIR" \
    NOTIFIER_INTERVAL_MS=500 \
    NOTIFIER_PUSH_RECORDING=1 \
    NOTIFIER_PUSH_TOKEN="$E2E_PUSH_TOKEN" \
    NOTIFIER_VAPID_PUBLIC_KEY="$PUBLIC_VAPID_PUBLIC_KEY" \
    NOTIFIER_VAPID_PRIVATE_KEY="${VAPID_KEYS#* }" \
    node notifier/.generated/serve.js all >"$NOTIFIER_LOG" 2>&1 &
NOTIFIER_PID=$!
for _ in $(seq 1 25); do
    NOTIFIER_PGID="$(ps -o pgid= -p "$NOTIFIER_PID" 2>/dev/null | tr -d ' ')"
    [ -n "$NOTIFIER_PGID" ] && [ "$NOTIFIER_PGID" != "$(ps -o pgid= -p $$ | tr -d ' ')" ] && break
    NOTIFIER_PGID=""
    sleep 0.2
done
if [ -z "$NOTIFIER_PGID" ]; then
    echo -e "${RED}✗ Could not find the notifier's process group; stopping.${NC}"
    kill "$NOTIFIER_PID" 2>/dev/null || true
    exit 1
fi
for i in {1..60}; do
    if curl -s -o /dev/null "${E2E_PUSH_SERVER}/recorded" &&
        curl -s -o /dev/null "http://127.0.0.1:${NOTIFIER_INDEXER_PORT}/status" &&
        curl -s -o /dev/null -X OPTIONS "${PUBLIC_NOTIFIER}/subscriptions" &&
        curl -s -o /dev/null "${E2E_MISSIV}/"; then
        echo -e "${GREEN}✓ Notifier is ready${NC}"
        break
    fi
    if [ $i -eq 60 ]; then
        echo -e "${RED}✗ The notifier failed to start: ${NOTIFIER_LOG}${NC}"
        tail -20 "$NOTIFIER_LOG" 2>/dev/null || true
        exit 1
    fi
    sleep 1
done

# Build web app
echo -e "\n${GREEN}🔨 Building web app...${NC}"
cd "$WEB_DIR"
# Pin the e2e build to the host THIS RUN started. Exported shell env has the
# highest priority in ldenv (it beats every .env file), so a developer's
# .env.local cannot leak into the e2e build, while manual `pnpm dev` remains
# free to use them.
#
# It used to be pinned EMPTY, and the reason was that the hosted popup flow
# needs a service to talk to and there was none to start. There is now:
# @etherplay/dev-wallet-host, running above. So this variant tests the flow the
# other one cannot, and the wallet path it shares with local-signer is still
# covered, since TARGET_STEP is code rather than env and the build signs in
# either way.
#
# The value must be the started host's origin TO THE CHARACTER. The popup posts
# its result to whatever origin the app declares, so a build pointing at another
# spelling of the same machine produces a sign-in that completes in the popup
# and a result the app never receives, with no error on either side.
PUBLIC_WALLET_HOST="$WALLET_HOST_URL" pnpm build localhost
echo -e "${GREEN}✓ Web app built${NC}"

# Prove the build can reach the contracts before spending four minutes finding
# out through the UI.
#
# Every way the setup can go wrong ends identically: the app holds an address
# with no code on it, reads return "0x", and the suite fails several tests deep
# with "Failed to load messages" - a symptom that points at the app rather than
# at the setup. Two questions settle it in a second: is each exported address a
# contract on THIS run's chain, and is it the address the build shipped?
echo -e "\n${GREEN}🔎 Verifying the build points at this run's contracts...${NC}"

# The exported module is JSON with a TypeScript wrapper - parsed rather than
# grepped, so this reads the contracts' own addresses and not the first hex
# string that happens to look like one.
#
# Two wrappers exist, so the object is located rather than assumed. Up to
# @rocketh/export 0.19.12 the file was `export default {...} as const;`. From
# 0.19.19 it is a prelude of type aliases, then `const _deployments = {...} as
# const;`, then a default export that casts it (the aliases widen chain.rpcUrls
# and chain.properties, which `as const` had pinned to types nothing could be
# assigned to). Stripping a leading `export default` therefore left the prelude
# in place and JSON.parse died on `type JSONValue`, one step before the check
# this exists to perform.
DEPLOYED_ADDRESSES="$(node -e '
  const fs = require("fs");
  const src = fs.readFileSync(process.argv[1], "utf-8");
  const match = src.match(/(?:const _deployments\s*=|export default)\s*(\{[\s\S]*\})\s*as const;/);
  if (!match) throw new Error(`no deployments object found in ${process.argv[1]}`);
  const addresses = Object.values(JSON.parse(match[1]).contracts || {}).map((c) => c.address);
  if (addresses.length === 0) throw new Error(`no contracts in ${process.argv[1]}`);
  console.log(addresses.join(" "));
' "$WEB_DIR/src/lib/deployments.ts")"

for address in $DEPLOYED_ADDRESSES; do
    CODE="$(curl -s -X POST "$RPC_URL" \
        -H "Content-Type: application/json" \
        -d "{\"jsonrpc\":\"2.0\",\"method\":\"eth_getCode\",\"params\":[\"$address\",\"latest\"],\"id\":1}")"
    if ! echo "$CODE" | grep -q '"result":"0x[0-9a-f]'; then
        echo -e "${RED}✗ No contract code at ${address} on ${RPC_URL}.${NC}"
        echo -e "${RED}  The exported deployment describes a different chain than${NC}"
        echo -e "${RED}  the one this run started, so every read will return 0x.${NC}"
        exit 1
    fi

    if ! grep -qri "$address" "$WEB_DIR/build" >/dev/null 2>&1; then
        echo -e "${RED}✗ The built app does not contain ${address}.${NC}"
        echo -e "${RED}  It was built against a different deployment than the one${NC}"
        echo -e "${RED}  just exported.${NC}"
        exit 1
    fi
    echo -e "${GREEN}✓ Build talks to ${address} on ${RPC_URL}${NC}"
done

# Run Playwright tests
echo -e "\n${GREEN}🧪 Running E2E tests...${NC}"
cd "$WEB_DIR"

# Run playwright without global-setup (we've done everything already)
# The webServer in playwright.config.ts will start the preview server
#
# Arguments are passed through, so a developer can narrow a run to one file or
# one test (`pnpm test:e2e e2e/tests/escape-hatch.e2e.ts`, or `-g "some name"`)
# instead of paying the full suite's minutes to see one assertion. Everything
# before this point still happens either way: the chain, the deploy and the
# build are what make a narrowed run mean anything, and skipping them is how a
# "quick" run ends up testing the previous build.
pnpm exec playwright test "$@"
TEST_EXIT_CODE=$?

echo -e "\n${GREEN}✅ E2E tests complete!${NC}"

# Return the test exit code
exit $TEST_EXIT_CODE
