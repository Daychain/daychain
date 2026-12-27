#!/bin/sh
# Proves on a real server that a model program cannot get out of its fence:
#
#   sudo sh engine/test/harness/fence-linux.sh
#
# It tries to break out in every way we know, first without the fence and then
# inside it, and prints one line per attempt. As administrator it does so under
# the same protections and in the same group as the service, with a user that
# exists only for this. Without sudo it tries as you. It takes a few seconds,
# contacts no other machine, and leaves nothing behind.
#
# It needs the folders engine/ and linux/ of Daychain next to each other, and
# Bun: on the PATH, or a Bun or Daychain program named in DAYCHAIN_BUN.
#
# The exit code is 0 when everything held, 1 when something did not, and 2 when
# it could not be tried.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
service=$here/../../../linux/unit/daychaind@.service
bun=${DAYCHAIN_BUN:-$(command -v bun || true)}
export BUN_BE_BUN=1 # A Daychain program then works as the Bun inside it.

say() { echo "$*" >&2; exit 2; }
[ "$(uname -s)" = Linux ] || say 'This is for Linux. On macOS, run: bun test engine/test/harness/jail.test.ts'
[ -x "$bun" ] || say 'Bun was not found. Put it on the PATH, or name a Bun or Daychain program in DAYCHAIN_BUN.'
echo "$(uname -srm), $(. /etc/os-release; echo "$PRETTY_NAME")"

if [ "$(id -u)" != 0 ]; then
    echo 'Tried as you. With sudo it is tried under the protections of the service.'
    exec timeout 55 "$bun" "$here/breakout.ts"
fi

[ -d /run/systemd/system ] || say 'systemd is not running here, so there is no service to imitate. Try again without sudo.'
[ -r "$service" ] || say "The service file is missing: $service"
name=daychain-breakout
unit=/run/systemd/system/$name.service
work=$(mktemp -d)
trap 'rm -rf "$unit" "$work"; systemctl daemon-reload' EXIT
"$bun" build --target=bun --outfile="$work/breakout.js" "$here/breakout.ts" >/dev/null
echo 'a secret of the service' >"$work/secret"

# All that the service file says about what the service can touch and do.
protections=$(grep -E '^(UMask|Protect[A-Za-z]+|Private[A-Za-z]+|NoNewPrivileges|CapabilityBoundingSet|AmbientCapabilities|Restrict[A-Z][A-Za-z]+|LockPersonality|SystemCall[A-Za-z]+|RemoveIPC)=' "$service") || say "No protections were found in $service"
groups=$(getent group docker >/dev/null && echo SupplementaryGroups=docker || true)
echo "Tried under the $(echo "$protections" | wc -l) protections of the service."

mkdir -p "$(dirname "$unit")"
cat >"$unit" <<UNIT
[Service]
Type=oneshot
TimeoutStartSec=55
DynamicUser=yes
User=$name
$groups
RuntimeDirectory=$name
WorkingDirectory=/run/$name
Environment=HOME=/run/$name BUN_BE_BUN=1 PATH=/usr/local/bin:/usr/bin:/bin
BindReadOnlyPaths=$bun:/run/$name-bun
LoadCredential=breakout.js:$work/breakout.js
LoadCredential=secret:$work/secret
StandardOutput=append:$work/out
StandardError=inherit
ExecStart=/bin/sh -c 'exec /run/$name-bun "\$CREDENTIALS_DIRECTORY/breakout.js"'
$protections
UNIT
systemctl daemon-reload
started=yes
systemctl start "$name" 2>/dev/null || started=no
[ ! -f "$work/out" ] || cat "$work/out"
[ $started = no ] || exit 0
status=$(systemctl show -p ExecMainStatus --value "$name")
why=$(systemctl show -p Result --value "$name")
systemctl reset-failed "$name"
[ "$status" != 1 ] || exit 1
say "It could not be tried to the end ($why, $status). See: journalctl -u $name"
