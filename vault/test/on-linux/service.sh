# Inside the container, as root. run.sh starts it.
set -u
here=/in/vault/test bun=/in/bun live=/var/lib/daychain/acme/live etc=/etc/daychain/acme unit=daychaind@acme.service failed=0
is() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1: $2, not $3"; failed=1; fi; }
has() { case $2 in *"$3"*) echo "ok    $1";; *) echo "WRONG $1: no \"$3\" in: $(echo "$2" | tail -c 600)"; failed=1;; esac; }
main() { systemctl show "$unit" -p MainPID --value; }
# Waits for the service to have done everything since the last mark, and gives what it said.
said() { for i in $(seq 100); do out=$(journalctl -u "$unit" --after-cursor="$mark" -o cat --no-pager); case $out in *READY*) break;; esac; sleep 0.1; done; echo "$out"; }
mark() { mark=$(journalctl -n 0 --show-cursor --no-pager | sed -n 's/^-- cursor: //p'); }
# Everything on this machine that a person or a program could read later. The input of the test is the only place left out.
search() { is "$1" "$($bun $here/on-linux/search.ts /in/values /var /etc /run /tmp /home /root)" "nothing"; }

echo "== a server with one factory, as linux/unit sets it up"
systemctl is-system-running --wait >/dev/null 2>&1
useradd --system --home-dir /var/lib/daychain/acme/home daychain-acme; groupadd --system docker
install -d -m 700 $etc/secrets; printf 'made-up-value-given-by-root' > $etc/secrets/GIVEN; printf 'mcp.linear.example\n' > $etc/secrets/GIVEN.hosts; chmod 600 $etc/secrets/*
head -c 32 /dev/urandom | systemd-creds encrypt --name=vault.key - $etc/vault.key.cred 2>/tmp/said; is "the key is locked with systemd-creds" $? 0
cp /in/linux/unit/daychaind@.service /etc/systemd/system/
install -d /etc/systemd/system/$unit.d; cp /in/linux/test/on-linux/weaker.conf /etc/systemd/system/$unit.d/
$bun $here/on-linux/search.ts --make /in/values; chmod 644 /in/values
cat > /etc/systemd/system/$unit.d/vault.conf <<X
[Service]
LoadCredentialEncrypted=vault.key:$etc/vault.key.cred
ExecStart=
ExecStart=/bin/sh -c 'mkdir -p $live; cp -n /in/elsewhere $live.elsewhere; part=again; [ -e $live/vault/vault.sealed ] || part=first; exec $bun $here/service.ts $live \$part'
StandardInput=file:/in/values
X
mark; systemctl daemon-reload; systemctl start $unit; out=$(said)
has "the service has done everything with its secrets" "$out" READY
has "with the key from systemd" "$out" 'given by systemd to this service alone'
is "as its own user, without a screen" "$(ps -o user:20=,tty= -p "$(main)" | tr -s ' ')" "daychain-acme ?"
has "what root gave with LoadCredential is used" "$out" "GIVEN"
has "and only for the host that root wrote next to it" "$(echo "$out" | grep -A25 'other host for what root gave')" "wrong_host"
is "no key lies next to the vault" "$(ls $live/vault | tr '\n' ' ')" "vault-record.db vault-record.db-shm vault-record.db-wal vault.sealed "
is "its files are for it alone" "$(stat -c '%U %a' $live/vault $live/vault/* | sort -u | tr '\n' ' ')" "daychain-acme 600 daychain-acme 700 "
search "no value in a file, the log, a process or an environment"
is "what root gave stands nowhere else" "$(grep -raFl made-up-value-given-by-root /var /tmp /home /root 2>/dev/null | wc -l)" 0
$bun -e 'await Bun.write("/var/tmp/left", btoa("robot:" + (await Bun.file("/in/values").json()).key))'; has "and the search finds one that is left there on purpose" "$($bun $here/on-linux/search.ts /in/values /var /etc)" "/var/tmp/left: key"; rm /var/tmp/left
useradd stranger; is "the key lies where systemd says" "$(stat -c %s /run/credentials/$unit/vault.key)" 32
runuser -u stranger -- cat /run/credentials/$unit/vault.key >/dev/null 2>&1; [ $? -ne 0 ]; is "another user does not get the key" $? 0

echo "== killed, and started again by systemd"
mark; before=$(main); kill -9 "$before"; out=$(said); [ "$(main)" != "$before" ]; is "it is a new program" $? 0
has "everything still works" "$out" READY; has "the vault opened" "$out" "state: \"open\""
search "still no value anywhere"

echo "== the administrator changes the key"
mv $etc/vault.key.cred $etc/old; systemd-creds decrypt --name=vault.key $etc/old - | systemd-creds encrypt --name=vault.key.old - $etc/vault.key.old.cred
head -c 32 /dev/urandom | systemd-creds encrypt --name=vault.key - $etc/vault.key.cred
echo "LoadCredentialEncrypted=vault.key.old:$etc/vault.key.old.cred" >> /etc/systemd/system/$unit.d/vault.conf
mark; systemctl daemon-reload; systemctl restart $unit; has "with both keys" "$(said)" READY
sed -i '/vault.key.old/d' /etc/systemd/system/$unit.d/vault.conf; rm $etc/old $etc/vault.key.old.cred
mark; systemctl daemon-reload; systemctl restart $unit; has "with the new one alone" "$(said)" READY
search "still no value anywhere"

echo "== the same data without its key, as after a restore on another server"
head -c 32 /dev/urandom | systemd-creds encrypt --name=vault.key - $etc/vault.key.cred
mark; systemctl restart $unit; sleep 2; has "it says so and gives nothing" "$(journalctl -u $unit --after-cursor="$mark" -o cat --no-pager)" 'state: "wrong_key"'
systemctl stop $unit
search "still no value anywhere"

echo "== a full disk"
runuser -u stranger -- $bun $here/on-linux/disk.ts /small || failed=1
[ $failed = 0 ] && echo "All of it is as it should be." || { echo "Something is wrong."; exit 1; }
