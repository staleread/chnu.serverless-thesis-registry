#!/usr/bin/env bash
# Shows or sets the rejection counter mode by deploying the matching bundle. exp-c-concurrent.sh
# does this itself; use this helper to inspect the state, or to recover if that script was
# killed before it could restore the original code.
#
# Usage: experiments/counter-mode.sh status|atomic|non-atomic
EXPERIMENTS_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$EXPERIMENTS_DIR/../scripts/lib.sh"
source "$EXPERIMENTS_DIR/bundle.sh"

mode=${1:-}
[[ $# == 1 && $mode =~ ^(status|atomic|non-atomic)$ ]] || die "usage: $0 status|atomic|non-atomic"

start_run counter-mode
build_bundles
read_code
describe_code "$CODE_SHA"
if [[ $mode == status ]]; then
  exit 0
fi

if [[ $(code_mode "$CODE_SHA") == "$mode" ]]; then
  log "already in $mode mode; nothing to change"
else
  save_deployed_code "$RUN_DIR/previous-code.zip"
  deploy_zip "$RUN_DIR/$mode.zip"
fi
