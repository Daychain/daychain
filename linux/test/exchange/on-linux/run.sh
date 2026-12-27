#!/bin/sh
# Update, backup and restore on a Linux with a real systemd, and the power cut in the middle of them: the container is killed and started again.
#   BUN_LINUX=<the folder that linux/build.sh takes> sh linux/test/exchange/on-linux/run.sh
# CUTS="1 5 11" cuts the power after other numbers of seconds, and KILLS="1 5" kills only the command then. It uses two images that are here: postgres:17 is a Debian 13 with systemd, and git comes from the other. Nothing is downloaded. The two versions of
# the program are ours, signed with a made-up key, with stand-in.ts in the place of the service.
# NAME, GIT and PROCESSOR (x64 or arm64) are for a Docker on another machine, reached with DOCKER_HOST: another name for the container, the image that git comes from, and what it runs on.
# SERVICE=real leaves the service as it is in this repository. Nothing works there, because Docker and a model are missing, but all of the rest is what a person gets.
set -eu
name=${NAME:-daychain-spike-exchange} system=postgres:17 git=${GIT:-python:3.12-bookworm}
root=$(CDPATH= cd -- "$(dirname -- "$0")/../../../.." && pwd) here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
work=$(mktemp -d); trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT INT TERM
case ${PROCESSOR:-$(uname -m)} in arm64 | aarch64) processor=arm64 ;; *) processor=x64 ;; esac

mkdir -p "$work/tree/app" "$work/in"
(cd "$root" && tar -cf - --exclude node_modules --exclude target engine server factory cli packs api extend integrations vault linux app/dist shell/connect/contract tools/compile.ts) | tar -C "$work/tree" -xf -
ln -s "$root/engine/node_modules" "$work/tree/engine/node_modules"
[ ! -d "$root/server/node_modules" ] || ln -s "$root/server/node_modules" "$work/tree/server/node_modules"
cd "$work/tree"
bun "$here/made-up-key.ts" "$work/key" linux/src/program/release-key.ts
if [ "${SERVICE:-}" != real ]; then
  cp "$here/program.ts" linux/src/program.ts
  cp "$root/linux/src/program.ts" linux/src/program-as-shipped.ts
fi
for version in 1.0.0 2.0.0; do
  sed -E "s/^(export const version[^=]*= )\"[0-9.]+\"/\\1\"$version\"/" "$root/factory/src/box.ts" > factory/src/box.ts
  sed -E "s/(\"version\": )\"[0-9.]+\"/\\1\"$version\"/" "$root/server/package.json" > server/package.json
  SIGN_WITH="$work/key" OUT="$work/$version" sh linux/build.sh "$processor" >/dev/null 2>"$work/said" || { cat "$work/said" >&2; exit 1; }
  mv "$work/$version/daychain-linux-$processor" "$work/in/$version"
done
cp "$here/flow.sh" "$root/linux/test/on-linux/weaker.conf" "$work/in/"

docker run -d --name "$name" --memory 512m --pids-limit 512 --network none --security-opt writable-cgroups=true --tmpfs /run --tmpfs /run/lock --tmpfs /tmp --stop-signal SIGRTMIN+3 -e container=docker --entrypoint /lib/systemd/systemd "$system" >/dev/null
docker run --rm --name "$name-git" --network none --memory 512m --entrypoint tar "$git" -C / -cf - usr/bin/git usr/lib/git-core usr/share/git-core | docker exec -i "$name" tar -C / -xf -
COPYFILE_DISABLE=1 tar -C "$work/in" -cf - . | docker exec -i "$name" sh -c 'mkdir /in && tar -C /in -xf - 2>/dev/null; chown -R root:root /in; chmod -R a+rX /in'
flow() { docker exec "$name" bash /in/flow.sh "$@"; }
if [ "${SERVICE:-}" = real ]; then flow real; exit; fi
flow install
for after in ${KILLS:-0.5 1 1.6 2.5}; do flow killed "$after"; done
for after in ${CUTS:-0.3 0.7 1.1 1.5 2.5 6}; do
  docker exec -d "$name" /opt/daychain/bin/daychain server:update /in/2.0.0
  sleep "$after"
  docker kill -s KILL "$name" >/dev/null
  docker start "$name" >/dev/null
  flow "power gone after $after s"
done
flow whole
flow asked
