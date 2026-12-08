#!/usr/bin/env bash
# Experiment c: five parallel uploads whose records are all stale; compare the rejection
# counter with the expected value in atomic or non-atomic mode.
#
# Usage: experiments/exp-c-concurrent.sh atomic|non-atomic
# Environment: RECORDS_PER_FILE (default 5), LOG_WAIT_SECONDS (default 480),
#              METRICS_DELAY_SECONDS (default 180)
EXPERIMENTS_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$EXPERIMENTS_DIR/../scripts/lib.sh"
source "$EXPERIMENTS_DIR/bundle.sh"

mode=${1:-}
[[ $# == 1 && $mode =~ ^(atomic|non-atomic)$ ]] || die "usage: $0 atomic|non-atomic"
readonly FILES=5
records=${RECORDS_PER_FILE:-5}
[[ $records =~ ^[1-9][0-9]*$ ]] || die "RECORDS_PER_FILE must be a positive integer"
metrics_delay=${METRICS_DELAY_SECONDS:-180}

NEED_RESTORE=0
ORIGINAL_SHA=""
ORIGINAL_ZIP=""

restore_code() { # runs in a subshell so that a failure cannot abort the exit handler
  (
    section "restore the original function code"
    # An interrupted run may leave an update in progress; read_code refuses to act during one.
    awsq lambda wait function-updated --function-name "$FUNCTION" ||
      log "waiting for the previous update failed (error above); trying to restore anyway"
    read_code
    if [[ $CODE_SHA == "$ORIGINAL_SHA" ]]; then
      log "code already equals the original"
      describe_code "$CODE_SHA"
    else
      deploy_zip "$ORIGINAL_ZIP"
    fi
  )
}

experiment_cleanup() {
  ((NEED_RESTORE)) || return 0
  if restore_code; then
    NEED_RESTORE=0
    return 0
  fi
  log "!!! RESTORE FAILED. The function may still run the $mode bundle."
  log "!!! Check: experiments/counter-mode.sh status"
  log "!!! Original code saved in $ORIGINAL_ZIP (CodeSha256=$ORIGINAL_SHA); redeploy it with:"
  log "!!!   aws lambda update-function-code --function-name $FUNCTION --zip-file fileb://$ORIGINAL_ZIP"
  return 1
}

start_run "exp-c-$mode"

section "deploy the $mode bundle"
build_bundles
read_code
ORIGINAL_SHA=$CODE_SHA
log "original code:"
describe_code "$ORIGINAL_SHA"
if [[ $(code_mode "$ORIGINAL_SHA") != "$mode" ]]; then
  ORIGINAL_ZIP=$RUN_DIR/original-code.zip
  save_deployed_code "$ORIGINAL_ZIP"
  NEED_RESTORE=1
  deploy_zip "$RUN_DIR/$mode.zip"
fi
read_code
[[ $(code_mode "$CODE_SHA") == "$mode" ]] || die "deployed code does not match mode $mode"
[[ $FUNCTION_TABLE == "$TABLE" ]] || die "TABLE_NAME is not $TABLE"
log "verified: function is in $mode mode"

section "seed: $records records with newer updatedAt"
seed_time=$(date -u +%s)
jq -n --argjson n "$records" --argjson t "$seed_time" \
  '[range(1; $n + 1) | {id: "c-\(.)", title: "Seed \(.)", author: "A", supervisor: "S", abstract: "X", updatedAt: $t}]' \
  >"$RUN_DIR/seed.json"
cat -- "$RUN_DIR/seed.json"
seed_key=incoming/exp-c-seed-$RUN_ID.json
start_ms=$(($(now_ms) - 60000))
upload "$RUN_DIR/seed.json" "$seed_key"
require_processed "$start_ms" "$seed_key"
jq -e --arg k "$seed_key" --argjson n "$records" "$JQ_LOG_DEFS"'
  any(.[]; body.msg == "processed" and body.key == $k and body.accepted == $n)' <<<"$LOGS" >/dev/null ||
  die "the seed file did not create/update all $records records"

prefix=exp-c-$mode-$RUN_ID
keys=()
files=()
for i in $(seq 1 "$FILES"); do
  files+=("$RUN_DIR/stale-$i.json")
  keys+=("incoming/$prefix-$i.json")
  jq -n --argjson n "$records" --argjson t "$((seed_time - 3600 - i))" --argjson i "$i" \
    '[range(1; $n + 1) | {id: "c-\(.)", title: "Stale file \($i) record \(.)", author: "A", supervisor: "S", abstract: "X", updatedAt: $t}]' \
    >"${files[-1]}"
done

# Keep the seed invocation out of the metric minute of the parallel uploads.
# Seconds the local clock is ahead of AWS, so that windows follow CloudWatch minutes.
aws_date=$(curl -sI "https://dynamodb.$REGION.amazonaws.com/" | tr -d '\r' | sed -n 's/^[Dd]ate: //p')
[[ -n $aws_date ]] || die "cannot read the AWS server time"
skew=$(($(date -u +%s) - $(date -u -d "$aws_date" +%s)))
log "local clock minus AWS clock: ${skew}s"
pause=$((61 - ($(date -u +%s) - skew) % 60))
log "waiting ${pause}s for the next full minute (clean 1-minute metric datapoints)"
sleep "$pause"

section "stale counter before"
read_counter
before=$COUNTER
expected=$((before + FILES * records))
log "EXPECTED counter after the uploads: $before + $FILES files * $records records = $expected"

section "$FILES parallel uploads"
metrics_start=$(($(date -u +%s) - skew))
start_ms=$(($(now_ms) - 60000))
pids=()
for i in "${!keys[@]}"; do
  (
    rc=0
    log "start put-object ${keys[$i]}"
    awsq s3api put-object --bucket "$BUCKET" --key "${keys[$i]}" --body "${files[$i]}" \
      --content-type application/json || rc=$?
    log "end put-object ${keys[$i]} exit=$rc"
    exit "$rc"
  ) >"$RUN_DIR/put-$i.log" 2>&1 &
  pids+=($!)
done
upload_failures=0
for pid in "${pids[@]}"; do wait "$pid" || upload_failures=$((upload_failures + 1)); done
for i in "${!keys[@]}"; do cat -- "$RUN_DIR/put-$i.log"; done
((upload_failures == 0)) || die "$upload_failures upload(s) failed (errors shown above)"

section "wait for all invocations (failed ones are retried after about 1 and 2 minutes)"
timed_out=0
wait_for_keys "$start_ms" "${LOG_WAIT_SECONDS:-480}" "${keys[@]}" || timed_out=1
sleep "$POLL_SECONDS" # let the last log lines arrive
fetch_logs "$start_ms"

section "stale counter after"
read_counter
after=$COUNTER

section "relevant logs"
related=$(correlate_logs "$prefix")
print_logs "$related"
printf '%s\n' "$related" >"$RUN_DIR/logs.json"

stats=$(jq -c "$JQ_LOG_DEFS"'{
  processed: [.[] | select(body.msg == "processed")] | length,
  rejectedStaleLogged: ([.[] | select(body.msg == "processed") | body.rejectedStale] | add // 0),
  failedAttempts: [.[] | select(body.msg == "processing failed")] | length,
  nonAtomicWarnings: [.[] | select(body.msg == "EXPERIMENT: non-atomic rejection counter is active")] | length,
  accessDenied: [.[] | select(.message | test("AccessDenied"))] | length,
  getItemDenied: [.[] | select(.message | test("not authorized to perform: dynamodb:GetItem"))] | length
}' <<<"$related")

section "result ($mode)"
log "log statistics: $stats"
log "counter before=$before expected=$expected actual=$after"
log "expected minus actual (lost updates only if every file succeeded first time): $((expected - after))"

problems=0
failed=$(jq '.failedAttempts' <<<"$stats")
warnings=$(jq '.nonAtomicWarnings' <<<"$stats")
if ((failed > 0 || timed_out)); then
  problems=1
  log "WARNING: $failed failed attempt(s), ${#FAILED_KEYS[@]} file(s) never succeeded, timed_out=$timed_out."
  log "Retries and failures change the counter and the failure queue: do not read the difference as lost updates."
fi
if (($(jq '.getItemDenied' <<<"$stats") > 0)); then
  log "DETECTED: AccessDenied for dynamodb:GetItem - the execution role does not allow the read of the non-atomic counter."
  log "The raw error lines are above. No workaround applied; permissions are left unchanged."
elif (($(jq '.accessDenied' <<<"$stats") > 0)); then
  log "DETECTED: AccessDenied in the function logs (raw lines above)."
fi
if [[ $mode == atomic ]] && ((warnings > 0)); then
  problems=1
  log "WARNING: the non-atomic counter ran during an atomic run - results are invalid."
fi
if [[ $mode == non-atomic ]] && ((warnings == 0)); then
  problems=1
  log "WARNING: no 'non-atomic rejection counter is active' log line - the experiment bundle may not be running."
fi

section "verify the code did not change during the run"
read_code
describe_code "$CODE_SHA"
if [[ $(code_mode "$CODE_SHA") != "$mode" ]]; then
  problems=1
  log "WARNING: mode changed during the run - results are invalid."
fi
if ((NEED_RESTORE)); then
  experiment_cleanup || die "could not restore the original code"
fi

log "waiting ${metrics_delay}s for CloudWatch metrics to arrive"
sleep "$metrics_delay"
metrics_end=$(($(date -u +%s) - skew))
print_metrics "$metrics_start" "$metrics_end"
log "to query again later: scripts/metrics.sh $(date -u -d "@$metrics_start" +%FT%TZ) $(date -u -d "@$metrics_end" +%FT%TZ)"

section "summary ($mode)"
log "counter before=$before expected=$expected actual=$after difference=$((expected - after)) stats=$stats"
((problems == 0)) || exit 2
