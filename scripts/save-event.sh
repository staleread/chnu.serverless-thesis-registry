#!/usr/bin/env bash
# Saves a full S3 event from the function's logs (line with msg "s3 event received").
#
# Usage: scripts/save-event.sh [--upload] [--key SUBSTRING] [--minutes N] [OUTPUT.json]
#   --upload   first upload a fresh one-record file and take its event
#   --key      only events whose object key contains SUBSTRING
#   --minutes  how far back to search (default 60)
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"

do_upload=0 key_filter="" minutes=60 output=""
while (($#)); do
  case $1 in
    --upload) do_upload=1 ;;
    --key) key_filter=${2:?--key needs a value} && shift ;;
    --minutes) minutes=${2:?--minutes needs a value} && shift ;;
    -h | --help) sed -n '2,7p' "${BASH_SOURCE[0]}" && exit 0 ;;
    -*) die "unknown option $1" ;;
    *) output=$1 ;;
  esac
  shift
done
[[ $minutes =~ ^[0-9]+$ ]] || die "--minutes must be a number"

start_run save-event
output=${output:-$OUT_DIR/events/s3-event-$RUN_ID.json}
mkdir -p -- "$(dirname -- "$output")"
start_ms=$(($(now_ms) - minutes * 60000))

if ((do_upload)); then
  key_filter=exp-a-seed-$RUN_ID
  key=incoming/$key_filter.json
  jq -n --arg id "a-$RUN_ID" --argjson now "$(date -u +%s)" \
    '[{id: $id, title: "Duplicate event seed", author: "A", supervisor: "S", abstract: "X", updatedAt: $now}]' \
    >"$RUN_DIR/seed.json"
  section "upload $key"
  upload_ms=$(($(now_ms) - 60000))
  upload "$RUN_DIR/seed.json" "$key"
  section "wait for the import"
  require_processed "$upload_ms" "$key"
fi

section "search the log for 's3 event received'"
fetch_logs "$start_ms" '"s3 event received"'
# Robust to the payload being nested under .message (JSON log format), at top level,
# JSON-encoded as a string, or prefixed by text.
match=$(jq -c --arg k "$key_filter" '
  def tryjson:
    if type == "string"
    then (fromjson? // (capture("(?<j>\\{.*\\})"; "m").j | fromjson?) // .)
    else . end;
  [ .[]
    | . as $line
    | (.message | tryjson) | objects
    | (if (.message | tryjson | type) == "object" then (.message | tryjson) else . end)
    | select(.msg == "s3 event received")
    | (.event | tryjson) | objects
    | select((.Records[0].s3.object.key? // null) != null)
    | select(.Records[0].s3.object.key | contains($k))
    | {line: $line, event: .}
  ] | last // empty' <<<"$LOGS")

if [[ -z $match ]]; then
  log "matching lines returned by the log filter:"
  print_logs "$LOGS"
  die "no usable 's3 event received' line in the last $minutes min (is the new code deployed? try --upload)"
fi

section "raw log line"
print_logs "$(jq -c '[.line]' <<<"$match")"
# Identity fields are redacted before saving, so replays do not log them again.
jq '.event | walk(if type == "object" then
      with_entries(if .key == "principalId" or .key == "sourceIPAddress" then .value = "REDACTED" else . end)
    else . end)' <<<"$match" >"$output"
section "saved event: $output"
cat -- "$output"
printf '\n'
log "next: experiments/exp-a-duplicate.sh $output"
