#!/usr/bin/env bash
# Experiment a: deliver the same S3 event twice with asynchronous invocations.
#
# Usage: experiments/exp-a-duplicate.sh EVENT.json
source "$(dirname -- "${BASH_SOURCE[0]}")/../scripts/lib.sh"

(($# == 1)) || die "usage: $0 EVENT.json"
[[ -r $1 ]] || die "cannot read $1"
jq -e --arg b "$BUCKET" \
  '(.Records | length) > 0 and all(.Records[]; .s3.bucket.name == $b and (.s3.object.key | type) == "string"
   and ((.s3.object.versionId // .s3.object.eTag) != null))' "$1" >/dev/null ||
  die "$1 is not an S3 event for bucket $BUCKET"

urldecode() {
  local s=${1//+/ }
  s=${s//\\/\\\\}
  printf '%b' "${s//%/\\x}"
}

event_source=$1
start_run exp-a
event=$RUN_DIR/event.json
cp -- "$event_source" "$event"

idem_keys=()
while IFS=$'\t' read -r raw_key version; do
  idem_keys+=("$BUCKET/$(urldecode "$raw_key")#$version")
done < <(jq -r '.Records[] | [.s3.object.key, (.s3.object.versionId // .s3.object.eTag)] | @tsv' "$event")
ids_json=$(printf '%s\n' "${idem_keys[@]}" | jq -Rcs 'split("\n") | map(select(. != ""))')

section "event used for both invocations ($event_source)"
cat -- "$event"
printf '\nidempotency keys: %s\n' "$ids_json"

section "log history of these idempotency keys (last 3 days), before the experiment"
history_start=$(($(now_ms) - 3 * 24 * 3600 * 1000))
seen='[]'
for idem in "${idem_keys[@]}"; do
  fetch_logs "$history_start" "{ \$.message.idemKey = \"$idem\" }"
  print_logs "$LOGS"
  seen=$(jq -c --argjson seen "$seen" '$seen + map(.eventId)' <<<"$LOGS")
done

section "IDEMP item(s) before"
for idem in "${idem_keys[@]}"; do get_item "IDEMP#$idem"; done

start_ms=$(($(now_ms) - 120000))
# Anything already logged in the polling window is not an outcome of this run.
fetch_logs "$start_ms"
seen=$(jq -c --argjson seen "$seen" '$seen + map(.eventId) | unique' <<<"$LOGS")

new_outcomes() { # reads LOGS
  jq -c --argjson seen "$seen" --argjson ids "$ids_json" "$JQ_LOG_DEFS"'
    map(select(outcome and (body.idemKey as $k | $ids | index($k) != null)
               and (.eventId as $e | $seen | index($e) == null)))' <<<"$LOGS"
}

for n in 1 2; do
  section "invocation $n of 2"
  invoke_async "$event" "$RUN_DIR/invoke-$n.out"
  deadline=$((SECONDS + ${LOG_WAIT_SECONDS:-180}))
  while :; do
    sleep "$POLL_SECONDS"
    fetch_logs "$start_ms"
    found=$(new_outcomes)
    (($(jq 'length' <<<"$found") >= n * ${#idem_keys[@]})) && break
    ((SECONDS < deadline)) || die "no outcome log for invocation $n; check the log group"
    log "waiting for the outcome of invocation $n"
  done
  log "outcome lines so far:"
  print_logs "$found"
done

section "all log lines of this run's invocations"
fetch_logs "$start_ms"
found=$(new_outcomes)
print_logs "$(jq -c --argjson found "$found" "$JQ_LOG_DEFS"'
  ([$found[] | rid] | unique) as $rids | map(select(rid as $r | $rids | index($r) != null))' <<<"$LOGS")"

section "summary of outcome messages in this run"
jq -r "$JQ_LOG_DEFS"'.[] | "\(.timestamp / 1000 | floor | todate) \(rid) \(body.msg) \(body.idemKey)"' <<<"$found"

section "IDEMP item(s) after"
for idem in "${idem_keys[@]}"; do get_item "IDEMP#$idem"; done
