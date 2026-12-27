#!/bin/sh
# Starts Daychain for development: the service on its demo engine, and the app's dev server in front of it.
# Usage: tools/dev.sh. Needs Bun and npm. Stop both with Ctrl+C.
#   DAYCHAIN_HOME   state folder, default a daychain-dev folder under the temp directory.
#                   Without a config.json in it the service shows the demo project.
#   DAYCHAIN_PORT   port of the service, default 4181, so a service on the usual 4180 keeps running.
#   APP_PORT        port of the app's dev server, default 5173.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export DAYCHAIN_HOME="${DAYCHAIN_HOME:-${TMPDIR:-/tmp}/daychain-dev}"
port="${DAYCHAIN_PORT:-4181}"
app_port="${APP_PORT:-5173}"

for tool in bun npm; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "dev: \"$tool\" is needed but was not found." >&2
    exit 1
  fi
done
[ -d "$root/app/node_modules" ] || (cd "$root/app" && npm ci)

"$root/tools/daychaind" serve --port "$port" &
service=$!
trap 'kill "$service" 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM

tries=0
until bun -e "const r = await fetch('http://127.0.0.1:$port/api/health'); process.exit(r.ok ? 0 : 1)" >/dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -gt 40 ] || ! kill -0 "$service" 2>/dev/null; then
    echo "dev: the service did not start on port $port. Its message is above." >&2
    exit 1
  fi
  sleep 0.25
done

# The link carries the owner token of this development state folder, so the app opens signed in.
echo "dev: open http://127.0.0.1:$app_port/#token=$(cat "$DAYCHAIN_HOME/desktop.token")"
cd "$root/app"
VITE_DAYCHAIND="http://127.0.0.1:$port" npm run dev -- --port "$app_port" --strictPort
