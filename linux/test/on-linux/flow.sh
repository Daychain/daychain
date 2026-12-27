# The whole flow on a Debian 13 with systemd, as root, in a container that is thrown away. run.sh starts it.
set -u
here=/in new=/in/daychain daychain=/opt/daychain/bin/daychain failed=0
said() { sed 's/^/      /'; }
is() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1: $2, not $3"; failed=1; fi; }
has() { case $2 in *"$3"*) echo "ok    $1";; *) echo "WRONG $1:"; echo "$2" | said; failed=1;; esac; }
json() { "$here/bun" -e 'const o = JSON.parse(await Bun.stdin.text()); console.log(eval("o." + process.argv[1]))' "$1"; }
as() { login=$1; shift; runuser -u "$login" -- "$@"; }
unit() { systemctl show "$1" -p "$2" --value; }

echo "== a server with a login, SSH keys, and stand-ins that say git and Docker are there"
useradd -m anna; useradd -m stranger; groupadd --system docker
mkdir -p /etc/ssh; echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMlA8KmlWmywOM+teKhxaW3Z1By/Tkh43i26GTAMC62W root@build-01' > /etc/ssh/ssh_host_ed25519_key.pub
printf '#!/bin/sh\necho git version 2.47.3\n' > /usr/local/bin/git
printf '#!/bin/sh\ncase $1 in version) echo 29.5.2;; info) echo /var/lib;; esac\n' > /usr/local/bin/docker
chmod 755 /usr/local/bin/git /usr/local/bin/docker
mkdir -p /etc/systemd/system/daychaind@.service.d; cp "$here/weaker.conf" /etc/systemd/system/daychaind@.service.d/

echo "== install"
export SUDO_USER=anna
as anna "$new" server:install > /tmp/o 2>&1; is "an ordinary login is refused" $? 2
"$new" server:install --factory acme > /tmp/o; is "without a yes nothing happens" $? 3
[ -e /opt/daychain ] || [ -e /etc/daychain ]; is "and nothing was made" $? 1
for n in 1 2 3 4 5 6; do timeout -s KILL "0.$((n * 13))" "$new" server:install --factory acme --name "Acme shop" --memory 1.5 --yes > /dev/null 2>&1; done
"$new" server:install --factory acme --name "Acme shop" --memory 1.5 --yes --json > /tmp/o; is "killed six times on the way, then run to its end" $? 0
is "a code for anna" "$(json data.shown.person < /tmp/o)" anna
is "the server's key to compare" "$(json 'data.shown.serverKeys[0].fingerprint' < /tmp/o)" "SHA256:xHGX/m1LywacnQzJ/9ZgdWO7LXgQvHIySDujLVkk9Gk"
is "the service runs" "$(unit daychaind@acme ActiveState)" active
is "as its own user" "$(ps -o user:20= -p "$(unit daychaind@acme MainPID)" | tr -d ' ')" daychain-acme
is "it starts with the machine" "$(systemctl is-enabled daychaind@acme daychain-settle@acme | sort -u)" enabled
is "the door" "$(stat -c '%U:%G %a' /run/daychain/acme /run/daychain/acme/door.sock /run/daychain/acme/admin.sock | tr '\n' ' ')" "daychain-acme:daychain-acme 750 daychain-acme:daychain-acme 660 daychain-acme:daychain-acme 600 "
is "data, settings, secrets" "$(stat -c '%U:%G %a' /var/lib/daychain/acme /etc/daychain/acme /etc/daychain/acme/secrets /etc/daychain/acme/card.json /var/lib/daychain-admin/acme | tr '\n' ' ')" "daychain-acme:daychain-acme 700 root:daychain-acme 755 root:root 700 root:root 644 root:root 700 "
is "one owner" "$(json 'owners.length' < /var/lib/daychain/acme/live/record.json)" 1
is "daychain is on the path" "$(daychain --version --json | json data.version)" 0.1.0
"$new" server:install --factory beta --name Beta --memory 1.5 --yes > /tmp/o 2>&1; is "a second factory that does not fit is refused" $? 1
grep -E 'Choose|enough' /tmp/o | said

echo "== the bridge, as different logins"
has "anna sees her factory" "$(as anna $daychain bridge --list)" '{"short":"acme","name":"Acme shop","can":"open"}'
has "a stranger learns only that his login is the trouble" "$(as stranger $daychain bridge --list)" '{"short":"acme","name":"acme","can":"not-allowed"}'
has "and does not get in" "$(as stranger $daychain bridge --factory acme)" '"can":"not-allowed"'
as anna "$here/bun" "$here/linux/test/on-linux/through.ts" "$daychain" | said
as stranger curl -s --unix-socket /run/daychain/acme/door.sock http://localhost/ >/dev/null 2>&1; [ $? -ne 0 ]; is "a stranger cannot open the door himself" $? 0
as anna "$here/bun" -e 'try { await fetch("http://localhost/admin/state", { unix: "/run/daychain/acme/admin.sock" }); console.log("open") } catch { console.log("closed") }' > /tmp/o; is "the administrator's socket is closed to anna" "$(cat /tmp/o)" closed
chmod 770 /run/daychain/acme; has "a door in a folder that others can write in is refused" "$(as anna $daychain bridge --factory acme)" '"can":"not-allowed"'; chmod 750 /run/daychain/acme

echo "== secret, status, logs, invite"
printf 'made-up-value-123' | daychain server:secret GATEWAY_KEY > /tmp/o; is "a secret is stored" $? 0
is "for root alone" "$(stat -c '%U %a' /etc/daychain/acme/secrets/GATEWAY_KEY)" "root 600"
has "and the service got it" "$(daychain server:logs --lines 5)" "It got a key of 17 letters."
has "times say their zone" "$(daychain server:logs --lines 1)" " UTC  "
has "status" "$(daychain server:status)" "Acme shop (acme) runs. Daychain 0.1.0."
daychain server:status | said
has "a new owner" "$(daychain server:invite --new Maria)" "signs that device in as Maria, a new owner."
daychain server:invite --json | json data.person > /tmp/o; is "a further device" "$(cat /tmp/o)" anna

echo "== what the factory's own user puts in the way of the administrator"
other=/tmp/other.sock; "$here/bun" -e 'Bun.serve({ unix: "/tmp/other.sock", fetch: request => { console.log("ASKED " + request.url); return Response.json({ code: "WRONG", ends: Date.now() + 1e6, person: "x", owners: [], holds: [] }) } })' > /tmp/asked 2>&1 & helper=$!
sleep 0.5; chmod 666 "$other"
as daychain-acme sh -c 'cd /run/daychain/acme && mv admin.sock aside && ln -s /tmp/other.sock admin.sock'
daychain server:invite > /tmp/o 2>&1; is "a link in the place of the administrator's socket is not followed" "$? $(grep -c ASKED /tmp/asked) $(grep -c WRONG /tmp/o)" "1 0 0"
as daychain-acme sh -c 'cd /run/daychain/acme && mv -f aside admin.sock'; kill "$helper"
is "with its own socket back it answers" "$(daychain server:invite --json | json data.person)" anna
config=/var/lib/daychain/acme/live/config.json; as daychain-acme cp "$config" /tmp/kept
echo '{"computersMb":4242}' > /root/only-root.json; chmod 600 /root/only-root.json
as daychain-acme sh -c "rm $config; ln -s /root/only-root.json $config"
is "a link to a file of the administrator is not read" "$(daychain server:status --json | grep -c 4242)" 0
as daychain-acme sh -c "rm $config; mkfifo $config"
timeout 15 $daychain server:status > /dev/null; is "a pipe in the place of the settings holds nobody up" $? 0
as daychain-acme sh -c "rm $config; cp /tmp/kept $config"

echo "== what can go wrong"
was=$(unit daychaind@acme MainPID); kill -9 "$was"
for n in $(seq 1 60); do [ "$(daychain server:status --json | json 'data.factories[0].service')" = running ] && [ "$(unit daychaind@acme MainPID)" != "$was" ] && break; sleep 0.2; done
is "killed: it starts again, within 12 seconds" "$(unit daychaind@acme ActiveState) $(daychain server:status --json | json 'data.factories[0].service')" "active running"
for n in 1 2 3 4 5; do printf 'made-up-%s' "$n" | daychain server:secret GATEWAY_KEY > /dev/null || echo "WRONG secret $n"; done
is "five changed secrets do not make the next restart slower" "$(unit daychaind@acme NRestarts)" 1
cp /var/lib/daychain/acme/live/config.json /tmp/good; echo '{,' > /var/lib/daychain/acme/live/config.json; systemctl restart daychaind@acme; sleep 3
is "a mistake in the settings is not tried for ever" "$(unit daychaind@acme ActiveState) $(unit daychaind@acme ExecMainStatus) $(unit daychaind@acme NRestarts)" "failed 78 0"
has "status says what to do" "$(daychain server:status)" "Correct /var/lib/daychain/acme/live/config.json, then type: sudo systemctl restart daychaind@acme.service"
has "the app hears that it is not running" "$(as anna $daychain bridge --factory acme)" '"can":"not-running"'
cat /tmp/good > /var/lib/daychain/acme/live/config.json; systemctl restart daychaind@acme; sleep 1
is "corrected" "$(daychain server:status --json | json 'data.factories[0].service')" running
daychain server:install --yes > /tmp/o 2>&1; is "install once more changes nothing" "$? $(grep -c 'is set up already' /tmp/o)" "0 1"
systemctl stop daychaind@acme; [ -e /run/daychain/acme ]; is "stopped: the door is gone" $? 1
exit $failed
