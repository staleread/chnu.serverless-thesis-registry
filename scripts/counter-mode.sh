#!/usr/bin/env bash
# Shows or sets the rejection counter mode through the Lambda environment, preserving
# all other variables. exp-c-concurrent.sh does this itself; use this helper to inspect
# the state, or to recover if that script was killed before it could restore it.
#
# Usage: scripts/counter-mode.sh status|atomic|non-atomic
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"

mode=${1:-}
[[ $# == 1 && $mode =~ ^(status|atomic|non-atomic)$ ]] || die "usage: $0 status|atomic|non-atomic"

start_run counter-mode
read_env
describe_env "$ENV_JSON"
if [[ $mode == status ]]; then
  exit 0
fi

target=$(env_with_mode "$ENV_JSON" "$mode")
if [[ $target == "$ENV_JSON" ]]; then
  log "already in $mode mode; nothing to change"
else
  write_env "$target"
fi
