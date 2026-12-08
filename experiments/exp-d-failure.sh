#!/usr/bin/env bash
# Experiment d: forced failure. Invoke asynchronously with an event for an object that does
# not exist, follow all attempts, then read (never delete) the failure queue message.
#
# Usage: experiments/exp-d-failure.sh
# Environment: LOG_WAIT_SECONDS (default 480), QUEUE_POLLS (default 8)
source "$(dirname -- "${BASH_SOURCE[0]}")/../scripts/lib.sh"

(($# == 0)) || die "usage: $0 (no arguments)"
start_run exp-d

key=incoming/exp-d-missing-$RUN_ID.json
etag=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
jq -n --arg region "$REGION" --arg bucket "$BUCKET" --arg key "$key" --arg etag "$etag" \
  --arg rule "$NOTIFICATION_NAME" --arg time "$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" '{Records: [{
    eventVersion: "2.1", eventSource: "aws:s3", awsRegion: $region, eventTime: $time,
    eventName: "ObjectCreated:Put",
    s3: {s3SchemaVersion: "1.0", configurationId: $rule,
         bucket: {name: $bucket, arn: "arn:aws:s3:::\($bucket)"},
         object: {key: $key, size: 1, eTag: $etag}}}]}' >"$RUN_DIR/event.json"

section "alarm states before"
show_alarms

section "event for a non-existing object"
cat -- "$RUN_DIR/event.json"

section "async invoke"
start_ms=$(($(now_ms) - 60000))
invoke_async "$RUN_DIR/event.json" "$RUN_DIR/invoke.out"

section "wait for $MAX_ATTEMPTS attempts (retries after about 1 and 2 minutes)"
deadline=$((SECONDS + ${LOG_WAIT_SECONDS:-480}))
attempts=0
while :; do
  sleep "$POLL_SECONDS"
  fetch_logs "$start_ms"
  now_attempts=$(count_msg "$key" "processing failed")
  if ((now_attempts > attempts)); then
    attempts=$now_attempts
    log "failed attempts logged: $attempts"
    show_alarms
  fi
  ((attempts < MAX_ATTEMPTS)) || break
  if ((SECONDS >= deadline)); then
    log "WARNING: timed out with only $attempts failed attempt(s)"
    break
  fi
  log "waiting: $attempts/$MAX_ATTEMPTS attempts"
done
sleep "$POLL_SECONDS"
fetch_logs "$start_ms"

section "logs of all attempts"
print_logs "$(correlate_logs "$key")"
if (($(count_msg "$key" "processed") > 0)); then
  die "unexpected: the event for $key was processed successfully"
fi

section "failure queue (receive only; messages are NOT deleted)"
found=""
for n in $(seq 1 "${QUEUE_POLLS:-8}"); do
  log "receive attempt $n"
  aws_call sqs receive-message --queue-url "$QUEUE_URL" --max-number-of-messages 10 \
    --visibility-timeout 5 --wait-time-seconds 10 \
    --message-system-attribute-names All --message-attribute-names All
  found=$(jq -c --arg k "$key" 'first(.Messages[]? | select(.Body | contains($k))) // empty' <<<"${AWS_OUT:-null}")
  [[ -z $found ]] || break
  sleep "$POLL_SECONDS" # longer than the visibility timeout
done
if [[ -n $found ]]; then
  section "message for $key (decoded body)"
  jq '.Body | (fromjson? // .)' <<<"$found"
else
  log "WARNING: no message containing $key received"
fi

section "alarm states after"
show_alarms
log "alarms can change a few minutes later; re-check with scripts/alarms.sh"

[[ -n $found ]] && ((attempts >= MAX_ATTEMPTS)) || exit 2
