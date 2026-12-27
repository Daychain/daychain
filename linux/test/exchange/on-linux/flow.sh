# Inside the container, as root. run.sh starts it once for each part.
set -u
daychain=/opt/daychain/bin/daychain data=/var/lib/daychain/acme log=/var/lib/daychain/acme/steps.log admin=/var/lib/daychain-admin/acme failed=0
is() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1: $2, not $3"; failed=1; fi; }
unit() { systemctl show "$1" -p "$2" --value; }
until_true() { for _ in $(seq 1 300); do if eval "$1"; then return 0; fi; sleep 0.1; done; echo "WRONG it never came: $1"; systemctl status 'daychaind@acme' 'daychain-settle@acme' --no-pager | tail -30; failed=1; return 1; }
state() { perl -MIO::Socket::UNIX -e '$s = IO::Socket::UNIX->new(Peer => "/run/daychain/acme/admin.sock") or exit 1; print $s "GET /admin/state HTTP/1.0\r\nHost: localhost\r\n\r\n"; local $/; print <$s>'; }
steps() { grep -s '^done' "$log" | wc -l; }
works() { before=$(steps); until_true '[ "$(steps)" -gt $((before + 5)) ]'; }
# The program and the version that its last start wrote down, no start on data of a newer one, nothing left over.
sound() {
  until_true '[ ! -e "$admin/update.json" ] && [ "$(systemctl is-active daychain-settle@acme)" != activating ]'
  until_true 'state | grep -q "\"holds\":\[\]"'
  works
  now=$(readlink /opt/daychain/acme/current)
  is "$1: at work in one version, $now" "versions/$(grep '^start' "$log" | tail -1 | cut -d' ' -f2).0.0" "$now"
  is "$1: no program opened data of a newer one" "$(grep -c '^MIX' "$log")" 0
  # After an update that was accepted the older program and its data are kept, and nothing else ever is.
  back=0; [ "$now" = versions/1.0.0 ] || back=1
  is "$1: a way back, and no other data and no notice left over" "$(ls "$admin" | grep -c way-back) $(ls "$data" | grep -c '^before-') $(ls "$data" | grep -c 'partial$') $(grep -c '"updating":true' /etc/daychain/acme/card.json)" "$back $back 0 0"
  # A cut before the update wrote down that it began leaves a program that nobody uses. The next update takes it away.
  others=$(ls /opt/daychain/acme/versions | grep -cvx "${now#versions/}")
  if [ "$1" = "after the update" ]; then is "$1: only the program of the way back is kept" "$others" 1; elif [ "$others" != "$back" ]; then echo "      an unused program is left over"; fi
  # Every step has its number once: nothing that was done is done again, or it was lost in between.
  is "$1: no work was lost" "$(grep '^done' "$log" | cut -d' ' -f2 | sort | uniq -d | wc -l)" 0
}

current() { readlink /opt/daychain/acme/current; }
# As an owner who presses Continue. The numbers of the steps begin again where the older data ends.
lifted() { rm "$data/live/holds/restored"; : > "$log"; echo 'start 1' >> "$log"; works; }
go_back() {
  $daychain server:update --back --yes > /tmp/o 2>&1; is "back to the version from before the update" "$? $(current)" "0 versions/1.0.0"
  is "it waits for an owner" "$(state | grep -o '"holds":\[[^]]*\]')" '"holds":["restored"]'
  is "and nothing of the newer one is left" "$(ls "$admin" | grep -c way-back) $(ls "$data" | grep -c '^before-') $(ls /opt/daychain/acme/versions)" "0 0 1.0.0"
}

for _ in $(seq 1 100); do [ "$(systemctl is-system-running 2>/dev/null)" != starting ] && [ -S /run/systemd/private ] && break; sleep 0.1; done
case $1 in
  install | real)
    groupadd --system docker; mkdir -p /etc/ssh /etc/systemd/system/daychaind@.service.d
    echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMlA8KmlWmywOM+teKhxaW3Z1By/Tkh43i26GTAMC62W root@build-01' > /etc/ssh/ssh_host_ed25519_key.pub
    printf '#!/bin/sh\ncase $1 in version) echo 29.5.2;; info) echo /var/lib;; esac\n' > /usr/local/bin/docker; 
    # The git that is here is 2.39, a little older than the installation wants. Update and backup need nothing of the newer one.
    printf '#!/bin/sh\n[ "$1" = --version ] && echo git version 2.47.3 && exit\nexec /usr/bin/git "$@"\n' > /usr/local/bin/git; chmod 755 /usr/local/bin/docker /usr/local/bin/git
    cp /in/weaker.conf /etc/systemd/system/daychaind@.service.d/
    /in/1.0.0 server:install --factory acme --name Acme --memory 1.5 --yes > /tmp/o 2>&1; is "installed" $? 0; [ "$failed" = 0 ] || { cat /tmp/o; exit 1; }
    if [ "$1" = install ]; then works; exit $failed; fi
    says() { is "$1" "$(state | grep -c "$2")" 1; }
    $daychain bridge --list > /tmp/o; is "the bridge finds the door" "$(grep -c '"can":"open"' /tmp/o)" 1
    says "it has its first owner" '"owners":\[{"id":"root"'
    printf 'made-up-value-123' | $daychain server:secret GATEWAY_KEY > /dev/null; is "it starts again with a secret" $? 0
    $daychain server:backup --json > /tmp/o; is "a backup" $? 0; backup=$(grep -o '"folder":"[^"]*"' /tmp/o | cut -d'"' -f4)
    $daychain server:update /in/2.0.0 > /tmp/o 2>&1; is "an update" "$? $(current)" "0 versions/2.0.0"
    says "the new one answers" '"version":"2.0.0"'
    go_back
    says "the old one answers" '"version":"1.0.0"'
    rm "$data/live/holds/restored"
    $daychain server:update /in/2.0.0 > /tmp/o 2>&1; is "and forward again" "$? $(current)" "0 versions/2.0.0"
    $daychain server:restore "$backup" --yes > /tmp/o 2>&1; is "a backup is put back" "$? $(readlink $data/live)" "0 data-2"
    is "it waits for an owner" "$(state | grep -o '"holds":\[[^]]*\]')" '"holds":["restored"]'
    rm /etc/daychain/acme/secrets/GATEWAY_KEY; $daychain server:restore "$backup" --yes 2>&1 | grep -A1 'Secrets are in no backup'
    $daychain server:invite > /dev/null; is "a code can be made" $? 0
    systemctl show daychaind@acme -p MemoryCurrent; $daychain server:logs --lines 12; $daychain server:status | tail -n +2 ;;
  killed)
    # Only the command dies, and nobody types anything afterwards.
    if [ "$(current)" = versions/2.0.0 ]; then go_back; lifted; fi
    $daychain server:update /in/2.0.0 > /dev/null 2>&1 & command=$!
    sleep "$2"; kill -9 "$command"; wait "$command" 2>/dev/null
    sound "the command was killed after $2 s" ;;
  whole)
    if [ "$(current)" = versions/1.0.0 ]; then $daychain server:update /in/2.0.0 > /tmp/o 2>&1; is "an update" $? 0; tail -1 /tmp/o; fi
    sound "after the update"
    is "the command is new too" "$($daychain --version --json | grep -o '"version":"[^"]*"')" '"version":"2.0.0"'
    is "the service runs as its own user" "$(ps -o user:20= -p "$(unit daychaind@acme MainPID)" | tr -d ' ')" daychain-acme
    go_back; lifted
    $daychain server:update /in/2.0.0 > /tmp/o 2>&1; is "and forward again" "$? $(current)" "0 versions/2.0.0"
    $daychain server:backup --json > /tmp/o; is "a backup while it works" $? 0; backup=$(grep -o '"folder":"[^"]*"' /tmp/o | cut -d'"' -f4)
    is "the backup is root's alone" "$(stat -c '%U %a' "$backup")" "root 700"
    works
    $daychain server:restore "$backup" --yes > /tmp/o 2>&1; is "put back" $? 0
    is "it waits for an owner" "$(state | grep -o '"holds":\[[^]]*\]')" '"holds":["restored"]'
    before=$(steps); sleep 1; is "and does nothing meanwhile" "$(steps)" "$before"
    is "the data of before is still there" "$(readlink $data/live) $(ls $data | grep -c '^data-')" "data-2 2"
    is "and no way back to data that is older than that" "$($daychain server:update --back --yes 2>&1 | grep -c 'There is no way back')" 1
    $daychain server:status | tail -n +2 ;;
  asked)
    # What the service of a real factory does: it writes a request into its folder, and has no right for anything else.
    asks=$data/asks; as() { setpriv --reuid=daychain-acme --regid=daychain-acme --init-groups --no-new-privs "$@"; }
    ask() { id=$1; as sh -c 'umask 077; mkdir -p "$1"; cat > "$1/$2.half" && mv "$1/$2.half" "$1/$2.json"; : > "$1/new"' - "$asks" "$id"; }
    # A new version is watched for a minute before the update has ended.
    ended() { for _ in $(seq 1 1500); do grep -qs '"ended":[0-9]' "$asks/$1.said" && break; sleep 0.1; done; cat "$asks/$1.said"; }
    was() { echo "\"was\":{\"version\":\"$(current | cut -d/ -f2)\",\"data\":\"$(readlink "$data/live")\"}"; }
    is "it looks for requests" "$(systemctl is-active daychain-asked@acme.path)" active
    if [ "$(current)" = versions/2.0.0 ] && [ -e "$admin/way-back.json" ]; then go_back; lifted; fi
    [ ! -e "$data/live/holds/restored" ] || lifted
    from=$(current)
    echo '{"v":1,"id":"a1","word":"backup","at":1,"keep":14}' | ask a1; ended a1 > /tmp/o; is "a copy, asked for by the service" "$(grep -c '"opened":true' /tmp/o)" 1
    backup=$(grep -o '"backup":"[^"]*"' /tmp/o | cut -d'"' -f4)
    is "the copy is root's alone" "$(stat -c '%U %a' "/var/backups/daychain/acme/$backup")" "root 700"
    is "the answer belongs to the factory" "$(stat -c '%U %a' "$asks/a1.said")" "daychain-acme 600"
    until_true "grep -qs '$backup' '$asks/known'"
    works
    if [ "$from" = versions/1.0.0 ]; then
      as sh -c 'umask 077; cat /in/2.0.0 > "$1/a2.program"' - "$asks"
      echo "{\"v\":1,\"id\":\"a2\",\"word\":\"update\",\"at\":2,\"version\":\"2.0.0\",$(was)}" | ask a2; ended a2 | grep -o '"says":"[^"]*"'
      is "an update, asked for by the service" "$(current)" versions/2.0.0
      sound "after the update that was asked for"
      echo "{\"v\":1,\"id\":\"a3\",\"word\":\"back\",\"at\":3,$(was)}" | ask a3; ended a3 > /dev/null; is "going back, asked for" "$(current)" versions/1.0.0
      lifted
      # Not signed, and a link to something that only root may read.
      as sh -c 'umask 077; head -c 5000 /in/2.0.0 > "$1/a4.program"; ln -s /etc/shadow "$1/a5.program"' - "$asks"
      echo '{"v":1,"id":"a4","word":"update","at":4,"version":"2.0.0"}' | ask a4; is "a program without a signature is not taken" "$(ended a4 | grep -c 'not a signed release')" 1
      echo '{"v":1,"id":"a5","word":"update","at":5,"version":"2.0.0"}' | ask a5; is "what the factory may not read is not read for it" "$(ended a5 | grep -c 'is not there any more')" 1
      is "nothing of it is left" "$(ls "$admin" | grep -c '^asked') $(current)" "0 versions/1.0.0"
      # The administrator's process dies in the middle, and systemd starts it once more.
      as sh -c 'umask 077; cat /in/2.0.0 > "$1/a6.program"' - "$asks"
      echo "{\"v\":1,\"id\":\"a6\",\"word\":\"update\",\"at\":6,\"version\":\"2.0.0\",$(was)}" | ask a6; until_true '[ -e "$admin/update.json" ]'
      systemctl kill -s KILL daychain-asked@acme.service; ended a6 | grep -o '"says":"[^"]*"'
      sound "killed in the middle of an update that was asked for"
      if [ "$(current)" = versions/2.0.0 ]; then echo "{\"v\":1,\"id\":\"a7\",\"word\":\"back\",\"at\":7,$(was)}" | ask a7; ended a7 > /dev/null; lifted; fi
    fi
    echo "{\"v\":1,\"id\":\"a8\",\"word\":\"remove\",\"at\":8,\"backup\":\"$backup\"}" | ask a8; ended a8 | grep -o '"says":"[^"]*"'
    echo "{\"v\":1,\"id\":\"a9\",\"word\":\"restore\",\"at\":9,\"backup\":\"$backup\",$(was)}" | ask a9; is "put back, asked for" "$(ended a9 | grep -c '"error":null')" 1
    is "it waits for an owner" "$(state | grep -o '"holds":\[[^]]*\]')" '"holds":["restored"]'
    systemctl status daychain-asked@acme.service --no-pager | tail -8 ;;
  *) sound "$1" ;;
esac
exit $failed
