#!/bin/sh
# Builds the program for a Linux server: service, engine, command, app pages, default factory and skills in one file.
# Usage: linux/build.sh arm64 | x64 | all
#
#   BUN_LINUX  Folder with Bun for Linux, one below the other as Bun packs them: aarch64/bun-linux-aarch64/bun and
#              x64/bun-linux-x64/bun. Nothing is downloaded here.
#   OUT        Where the programs go. Default: .local/linux, which git leaves alone.
#   SIGN_WITH  File with the private key of releases. Without it the programs are not signed, and server:update takes none of them.
#
# Prints the path of each program. Installs nothing.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
bun_version=1.4.5
out=${OUT:-"$root/.local/linux"}

say() { echo "build: $*" >&2; }
stop() { say "$*"; exit 1; }

case "${1:-}" in
  arm64 | x64) systems=$1 ;;
  all) systems="arm64 x64" ;;
  *) stop "say for which processor: linux/build.sh arm64, x64 or all." ;;
esac

command -v bun >/dev/null 2>&1 || stop "\"bun\" is needed but was not found."
[ "$(bun --version)" = "$bun_version" ] || stop "Bun $bun_version is needed, and this is $(bun --version). The program carries the same Bun that builds it."
[ -f "$root/app/dist/index.html" ] || stop "the app pages are not built: app/dist/index.html is missing. Build them first: cd app && npm ci && npm run build"
[ -d "$root/engine/node_modules/playwright-core" ] || stop "the engine's parts are missing. Get them first: cd engine && bun install"
[ -n "${BUN_LINUX:-}" ] || stop "set BUN_LINUX to a folder with Bun $bun_version for Linux. Nothing is downloaded here."

version=$(cd "$root" && bun -e 'import { version } from "./factory/src/box"; console.log(version)')
mkdir -p "$out"

for system in $systems; do
  case $system in arm64) base="$BUN_LINUX/aarch64/bun-linux-aarch64/bun" ;; x64) base="$BUN_LINUX/x64/bun-linux-x64/bun" ;; esac
  [ -f "$base" ] || stop "there is no Bun for Linux $system at $base."
  # Bun writes this into every copy of itself. It keeps an older one from being used by mistake.
  LC_ALL=C grep -a -q "$bun_version" "$base" || stop "$base is not Bun $bun_version."
  program="$out/daychain-linux-$system"
  say "building Daychain $version for Linux $system"
  bun "$root/tools/compile.ts" "$root/linux/src/program.ts" "$program.new" "linux-$system" "$base" >&2
  chmod 755 "$program.new"
  if [ -n "${SIGN_WITH:-}" ]; then
    bun "$root/linux/src/program/seal.ts" "$program.new" "$version" "linux-$system" "$SIGN_WITH" >&2 || { rm -f "$program.new"; exit 1; }
  else
    say "not signed, because SIGN_WITH is not set. It can be installed, and server:update does not take it."
  fi
  mv "$program.new" "$program"
  echo "$program"
done
say "see on a Linux machine whether everything is inside: ./daychain-linux-<processor> inside"
