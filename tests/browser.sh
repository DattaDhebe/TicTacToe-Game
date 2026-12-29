#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
chrome=${CHROME_BIN:-google-chrome}
temp=$(mktemp -d)
# A fresh origin and disposable profile keep the player's actual scores untouched.
python3 -u -m http.server 0 --bind 127.0.0.1 >"$temp/server.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true; rm -rf "$temp"' EXIT
for attempt in {1..50}; do
    port=$(sed -n 's/^Serving HTTP .* port \([0-9]*\) .*/\1/p' "$temp/server.log")
    [[ -n $port ]] && break
    sleep .1
done
if [[ -z $port ]]; then cat "$temp/server.log"; exit 1; fi
"$chrome" --headless --disable-gpu --user-data-dir="$temp/profile" \
    --virtual-time-budget=20000 --dump-dom "http://127.0.0.1:$port/tests/browser.html" \
    >"$temp/results.html" 2>"$temp/browser.log" || { cat "$temp/browser.log"; exit 1; }
sed -n '/<pre /,/<\/pre>/p' "$temp/results.html"
grep -q 'data-outcome="pass"' "$temp/results.html"
