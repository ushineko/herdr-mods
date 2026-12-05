#!/usr/bin/env bash
# Follows INSTALL.md in a throwaway Linux container, to show the install repeats on a
# clean machine: the Herdr release installer, the app fork's CI build, herdr-mods'
# tests and install.sh, herdr-app check on every mod, the layout and keys, the
# agent commands and the Claude tag hook. Then, under Xvfb with software Vulkan, it
# opens the window and checks that the layout loaded without errors.
#
# Usage (on an x86_64 Linux host with Docker; the fork has no Linux arm64 build):
#   tools/test-install-docker.sh [--keep]
# The container gets this checkout's files (committed or not) in place of
# `git clone`, so uncommitted changes are tested too.
# Everything else comes from the public downloads INSTALL.md names. --keep leaves
# the container running for a look (docker rm -f herdr-install-test afterwards).
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
name=herdr-install-test
keep=false
[[ ${1:-} == --keep ]] && keep=true
[[ $(uname -m) == x86_64 ]] || { echo "needs an x86_64 host (the fork builds no Linux arm64)" >&2; exit 1; }

docker rm -f "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" ubuntu:24.04 sleep infinity >/dev/null
cleanup() { $keep || docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "== packages (as INSTALL.md step 0 asks the person for)"
docker exec "$name" bash -c 'export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq && apt-get install -y -qq curl ca-certificates git xz-utils file jq xvfb \
    mesa-vulkan-drivers libvulkan1 libxkbcommon-x11-0 libxcb1 libx11-xcb1 libfontconfig1 \
    libwayland-client0 libxkbcommon0 libgl1 fonts-dejavu-core >/dev/null
  # Node 22+ for the tests (INSTALL.md step 0): Ubuntu 24.04 ships 18, so nodejs.org'"'"'s build.
  v=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | grep -o "node-v22[.0-9]*-linux-x64.tar.xz" | head -1)
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/$v" | tar xJf - -C /usr/local --strip-components=1
  node --version
  useradd -m -s /bin/bash tester'

echo "== this checkout as ~/git/herdr-mods (in place of git clone)"
# COPYFILE_DISABLE: macOS tar would add ._ metadata files.
(cd "$repo" && git ls-files -co --exclude-standard -z | COPYFILE_DISABLE=1 tar --null -T - -czf -) |
  docker exec -i "$name" bash -c 'mkdir -p /home/tester/git/herdr-mods && tar xzf - -C /home/tester/git/herdr-mods && chown -R tester: /home/tester/git'

docker exec -i -u tester -w /home/tester "$name" bash -s <<'EOF'
set -euo pipefail
export HOME=/home/tester PATH=/home/tester/.local/bin:$PATH
step() { printf '\n== %s\n' "$*"; }

step "1. release installer"
curl -fsSL https://releases.herdr.dev/app/install.sh | sh
step "1. the fork's CI build"
git clone -q --depth 1 -b ushineko/nested-tabs https://github.com/ushineko/herdr-app.git ~/git/herdr-app
~/git/herdr-app/ushineko/install-build
herdr-app --version
hc server status --json | jq -c '{core: .core.id, version}'

step "1. open the app once (Xvfb, software Vulkan) so it writes the app home"
Xvfb :99 -screen 0 1600x1000x24 >/tmp/xvfb.log 2>&1 &
export DISPLAY=:99
(herdr-app >/tmp/app.log 2>&1 &)
for _ in $(seq 60); do [[ -f ~/.config/herdr-app/AGENTS.md ]] && break; sleep 1; done
ls ~/.config/herdr-app/AGENTS.md ~/.config/herdr-app/herdr.d.ts

step "2. tests"
cd ~/git/herdr-mods
./run-tests.sh >/tmp/tests.log 2>&1 || { tail -60 /tmp/tests.log; exit 1; }
grep -E '^(ℹ|#) (tests|pass|fail|skipped)' /tmp/tests.log

step "3. install.sh"
./install.sh
for m in mods/*/; do herdr-app check ~/.config/herdr-app/mods/"$(basename "$m")" | tail -1; done
ls -l ~/.local/bin/herdr-open ~/.claude/skills/herdr-open | awk '{print $(NF-2), $(NF-1), $NF}'

step "5. layout and keys (with the app quit)"
herdr-app do app.quit >/dev/null 2>&1 || pkill -x herdr-app || true
sleep 2
src=~/git/herdr-mods/config/herdr-app/linux-windows
cp "$src/layouts/terminals-dock.json" ~/.config/herdr-app/layouts/
cp "$src/keys.json" ~/.config/herdr-app/keys.json
(herdr-app >/tmp/app.log 2>&1 &)
for _ in $(seq 60); do herdr-app status >/dev/null 2>&1 && break; sleep 1; done
herdr-app do layout.switch --name terminals-dock >/dev/null 2>&1 || true
sleep 5
herdr-app do space.new --name demo --folder "$HOME/git/herdr-mods" >/dev/null
sleep 5
herdr-app status | jq -c '{layout, errors}'
herdr-app shot /tmp/shot.png && echo "shot taken"

step "6. agent commands outside a Herdr terminal: exit 2"
set +e; herdr-open ~/git/herdr-mods/README.md; echo "herdr-open exit: $?"; set -e

step "6. Claude tag hook labels a terminal"
mkdir -p ~/.claude/hooks && cp ~/git/herdr-mods/tools/claude-hooks/herdr-app-claude-tag.sh ~/.claude/hooks/
t=$(hc run --bg --json -- sleep 600 | jq -r '.address')
echo '{"session_id":"0123abcd-0000-0000-0000-000000000000"}' | HC_TERMINAL_ID=$t bash ~/.claude/hooks/herdr-app-claude-tag.sh start
hc get "$t" --json | jq -c '{labels}'
echo '{"session_id":"0123abcd-0000-0000-0000-000000000000","reason":"clear"}' | HC_TERMINAL_ID=$t bash ~/.claude/hooks/herdr-app-claude-tag.sh end
hc get "$t" --json | jq -c '{labels}'
EOF

docker cp "$name":/tmp/shot.png "${TMPDIR:-/tmp}/herdr-install-test.png" 2>/dev/null &&
  echo "screenshot: ${TMPDIR:-/tmp}/herdr-install-test.png"
echo "== done"
