#!/usr/bin/env bash
# Prints the experiment metrics (1-minute period) for a time range.
#
# Usage: scripts/metrics.sh START END     e.g. 2026-12-01T10:00:00Z 2026-12-01T10:15:00Z
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"

(($# == 2)) || die "usage: $0 START END (UTC, ISO 8601)"
start=$(date -u -d "$1" +%s) || die "cannot parse START"
end=$(date -u -d "$2" +%s) || die "cannot parse END"
((end > start)) || die "END must be after START"

start_run metrics
print_metrics "$start" "$end"
