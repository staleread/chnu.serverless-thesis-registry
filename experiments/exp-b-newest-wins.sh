#!/usr/bin/env bash
# Experiment b: upload newer.json, then older.json; the newer data must survive.
# Input files come from scripts/generate-test-files.ts, run inside the run directory.
#
# Usage: experiments/exp-b-newest-wins.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/../scripts/lib.sh"

(($# == 0)) || die "usage: $0 (no arguments)"
tsx=$REPO_DIR/node_modules/.bin/tsx
[[ -x $tsx ]] || die "$tsx not found; run 'pnpm install' first"

start_run exp-b

section "generate input files"
(cd -- "$RUN_DIR" && mise exec -- "$tsx" "$SCRIPT_DIR/generate-test-files.ts")
newer=$RUN_DIR/data/newer.json
older=$RUN_DIR/data/older.json
jq -e -n --slurpfile n "$newer" --slurpfile o "$older" '
  ([$n[0][].id] == ["100", "101"]) and ([$o[0][].id] == ["100", "102"])
  and ($n[0][0].updatedAt > $o[0][0].updatedAt)' >/dev/null ||
  die "generated files do not have the expected ids/timestamps"
for f in "$newer" "$older"; do
  log "$f:"
  cat -- "$f"
  printf '\n'
done

read_items() { # LABEL; stores {id: updatedAt} in STORED
  local id
  section "items $1"
  STORED='{}'
  for id in 100 101 102; do
    get_item "REC#$id"
    STORED=$(jq -c --arg id "$id" --argjson item "${AWS_OUT:-null}" \
      'if $item.Item then .[$id] = ($item.Item.updatedAt.N | tonumber) else . end' <<<"$STORED")
  done
}

# Number of records in FILE that the condition "stored.updatedAt < new" rejects.
expected_stale() { # FILE
  jq --argjson s "$STORED" '[.[] | select($s[.id] != null and $s[.id] >= .updatedAt)] | length' "$1"
}

read_items "before any upload"
section "stale counter before"
read_counter
before=$COUNTER
expected=0

for name in newer older; do
  key=incoming/exp-b-$name-$RUN_ID.json
  stale=$(expected_stale "$RUN_DIR/data/$name.json")
  expected=$((expected + stale))
  section "upload $name.json as $key (expected stale rejections: $stale)"
  start_ms=$(($(now_ms) - 60000))
  upload "$RUN_DIR/data/$name.json" "$key"
  section "logs for $name.json"
  require_processed "$start_ms" "$key"
  read_items "after $name.json"
  section "stale counter after $name.json"
  read_counter
done

section "result"
log "stale counter: before=$before after=$COUNTER difference=$((COUNTER - before)) expected difference=$expected"
log "REC#100 expected to keep updatedAt=$(jq '.[0].updatedAt' "$newer") (newer.json); stored: $(jq '."100"' <<<"$STORED")"
