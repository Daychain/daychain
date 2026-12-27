#!/bin/sh
# The vault in a real systemd service, without a screen, and on a full disk. Run it on a Linux machine with Docker and Bun, never on a Mac.
#   sh vault/test/on-linux/run.sh [image]
# It makes one container without a network and without rights over the machine, and removes it. The image needs systemd 254: postgres:17 is a
# Debian 13 that has it. Every value in it is made up.
set -eu
image=${1:-postgres:17} name=daychain-vault-test-$$
root=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT INT TERM
# systemd has to be able to write its own groups, and to share what it mounts with its services, as it does by itself on a real server. Docker 28 and newer can allow just that. Before, it takes one right more, inside a namespace of its own.
if docker run --rm --network none --security-opt writable-cgroups=true --entrypoint /bin/true "$image" 2>/dev/null; then set -- --security-opt writable-cgroups=true
else set -- --cgroupns private --cap-add SYS_ADMIN --security-opt apparmor=unconfined; fi
docker run -d --name "$name" "$@" --memory 768m --pids-limit 512 --network none --tmpfs /run --tmpfs /run/lock --tmpfs /tmp --tmpfs /small:size=1m,mode=1777 --stop-signal SIGRTMIN+3 -e container=docker \
  --entrypoint /bin/sh "$image" -c 'mount -o remount,rw /sys/fs/cgroup 2>/dev/null; mount --make-rshared / 2>/dev/null; exec /lib/systemd/systemd' >/dev/null
sleep 2
docker exec "$name" mkdir -p /in
docker cp -q "$(readlink -f "$(command -v bun)")" "$name:/in/bun"
tar -C "$root" -cf - vault/contract.ts vault/src vault/test engine/src/computer engine/src/contract.ts linux/unit linux/test/on-linux/weaker.conf | docker exec -i "$name" tar -C /in -xf -
docker exec "$name" sh -c 'chown -R root:root /in; chmod -R a+rX /in'
docker exec "$name" bash /in/vault/test/on-linux/service.sh
