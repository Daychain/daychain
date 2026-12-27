#!/bin/sh
# Runs one of the programs in this folder on a Linux server with Docker and Bun, as root, in a folder that is given:
#   sh live/test/on-server/run.sh /home/someone/live first.ts
# Root is needed for three things only: a folder in memory for secrets, handing the keeper its two rights, and a small disk that can be full.
# The keeper and the front themselves run as a user number that nobody has. Everything that is made is called dc-live-dctest.* and is taken away again.
set -eu
base=$1 what=$2; shift 2
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
mkdir -p "$base"
# Two at the same time would take away each other's containers.
exec 9>"$base/lock"
flock -n 9 || { echo "These tests are running already."; exit 1; }
exec bun "$here/$what" "$base" "$@"
