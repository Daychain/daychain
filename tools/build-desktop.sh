#!/bin/sh
# Builds Daychain.app for this Mac: the web app, one program that is both the service and the command, and the desktop shell around them.
# Installs nothing outside this repository. Prints the path of the app on the last line.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
shell_dir="$root/shell"
tauri_dir="$shell_dir/src-tauri"

say() { echo "build-desktop: $*" >&2; }

if [ "$(uname -s)" != "Darwin" ]; then
  say "this script builds the macOS app and has to run on a Mac."
  exit 1
fi
for tool in bun npm cargo rustc; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    say "\"$tool\" is needed but was not found."
    exit 1
  fi
done

# 1. The web app. The service serves these pages; the app carries a copy.
if [ -f "$root/app/package.json" ]; then
  say "building the web app"
  if ! (cd "$root/app" && npm ci && npm run build); then
    if [ -f "$root/app/dist/index.html" ]; then
      say "the web app could not be built. Packaging the pages already in app/dist, which may be out of date."
    fi
  fi
fi
if [ ! -f "$root/app/dist/index.html" ]; then
  say "the web app is not built: app/dist/index.html is missing and could not be built here. Nothing was packaged."
  exit 2
fi

# 2. The service and the command as a single program. Tauri expects the build target in the file name.
if [ ! -f "$root/cli/src/main.ts" ]; then
  say "the program is missing: cli/src/main.ts was not found. Nothing was packaged."
  exit 2
fi
# The engine and the connectors have parts of their own. What stands in their lock files is taken, and nothing else.
for part in engine extend; do
  (cd "$root/$part" && bun install --frozen-lockfile >&2)
done
triple=$(rustc -vV | sed -n 's/^host: //p')
say "compiling the program for $triple"
mkdir -p "$tauri_dir/binaries/command"
# In the app the program is called daychaind. Under the name daychain it is the command, for Contents/Resources/bin.
ln -sfn ../../MacOS/daychaind "$tauri_dir/binaries/command/daychain"
service="$tauri_dir/binaries/daychaind-$triple"
bun "$root/tools/compile.ts" "$root/cli/src/main.ts" "$service"
# A compiled program cannot read files that sat beside the sources, so check that it runs at all.
if ! (cd / && "$service" help && "$service" --version) >/dev/null; then
  say "the compiled program does not run on its own (its error is above). Nothing was packaged."
  exit 1
fi

# 3. The shell. The Tauri command-line tool is installed inside shell/node_modules only.
say "building the desktop shell"
export CARGO_TARGET_DIR="$tauri_dir/target"
(cd "$shell_dir" && npm ci && npm run bundle)

app="$CARGO_TARGET_DIR/release/bundle/macos/Daychain.app"
for part in "Contents/MacOS/daychain-shell" "Contents/MacOS/daychaind" "Contents/Resources/bin/daychain" "Contents/Resources/app/index.html"; do
  if [ ! -e "$app/$part" ]; then
    say "the build finished, but $app/$part is missing."
    exit 1
  fi
done
if ! (cd / && "$app/Contents/Resources/bin/daychain" --version) >/dev/null; then
  say "the command in the app does not run: $app/Contents/Resources/bin/daychain"
  exit 1
fi
say "done"
echo "$app"
