#!/usr/bin/env bash
# Prints the current state of the two lab alarms.
#
# Usage: scripts/alarms.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"

(($# == 0)) || die "usage: $0 (no arguments)"
start_run alarms
show_alarms
