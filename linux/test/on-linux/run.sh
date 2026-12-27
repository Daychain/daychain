#!/bin/sh
# Runs flow.sh in a container with the image that is here, without a network and without rights over the machine.
#   BUN_LINUX=<the folder that linux/build.sh takes> sh linux/test/on-linux/run.sh [image]
# The image needs systemd 254: postgres:17 is a Debian 13 that has it. The program in it is ours, with a stand-in for the service.
set -eu
image=${1:-postgres:17} name=daychain-spike-flow
linux=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d); trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT INT TERM
case $(uname -m) in
  arm64|aarch64) target=bun-linux-arm64 base="$BUN_LINUX/aarch64/bun-linux-aarch64/bun" ;;
  *) target=bun-linux-x64 base="$BUN_LINUX/x64/bun-linux-x64/bun" ;;
esac
bun build --compile --no-compile-autoload-dotenv --no-compile-autoload-bunfig "--target=$target" "--compile-executable-path=$base" "$linux/test/server/program.ts" --outfile "$work/daychain" >&2
mkdir -p "$work/linux/test" "$work/linux/src"
cp "$base" "$work/bun"; cp "$linux/test/on-linux/flow.sh" "$linux/test/on-linux/weaker.conf" "$work/"
cp -R "$linux/test/on-linux" "$linux/test/bridge" "$work/linux/test/"; cp -R "$linux/src/bridge" "$linux/src/contract.ts" "$work/linux/src/"
docker run -d --name "$name" --hostname build-01 --memory 512m --pids-limit 512 --network none --security-opt writable-cgroups=true --tmpfs /run --tmpfs /run/lock --tmpfs /tmp --stop-signal SIGRTMIN+3 -e container=docker --entrypoint /lib/systemd/systemd "$image" >/dev/null
sleep 2
COPYFILE_DISABLE=1 tar -C "$work" -cf - . | docker exec -i "$name" sh -c 'mkdir /in && tar -C /in -xf - 2>/dev/null; chown -R root:root /in; chmod -R a+rX /in'
docker exec "$name" bash /in/flow.sh
