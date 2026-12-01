# shellcheck shell=bash
# Shared helpers for the Lab 4 experiment scripts. Source this file, do not run it.
# Every AWS call goes through `mise exec -- aws`, so the profile comes from mise.toml.

set -Eeuo pipefail
export AWS_PAGER=""

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
REPO_DIR=$(dirname -- "$SCRIPT_DIR")
OUT_DIR=$SCRIPT_DIR/.out

readonly REGION=us-east-1
readonly ACCOUNT=551162198290
readonly BUCKET=chnu-serverless-ratushniak-s3-1
readonly NOTIFICATION_NAME=94c3fac0-cb2a-475d-bfb0-9c66e96a291e
readonly FUNCTION=lab4-master-registry
readonly LOG_GROUP=/aws/lambda/lab4-master-registry
readonly TABLE=lab4-db
readonly QUEUE_URL=https://sqs.$REGION.amazonaws.com/$ACCOUNT/lab4-failures-queue
readonly ALARMS=(lab4-lambda-errors-alarm lab4-dynamodb-throttles-alarm)
readonly COUNTER_PK='STAT#rejected_updates'
readonly FLAG=EXPERIMENT_NON_ATOMIC_COUNTER
readonly DELAY_VAR=NON_ATOMIC_DELAY_MS
# Delay between read and write, set on the function only in non-atomic mode.
NON_ATOMIC_DELAY_MS=${NON_ATOMIC_DELAY_MS:-2000}

# Async invocations get 1 initial attempt and 2 retries (Lambda default).
readonly MAX_ATTEMPTS=3
POLL_SECONDS=${POLL_SECONDS:-10}

ts() { date -u +%Y-%m-%dT%H:%M:%SZ; }
now_ms() { date -u +%s%3N; }
log() { printf '[%s] %s\n' "$(ts)" "$*"; }
section() { printf '\n[%s] ===== %s =====\n' "$(ts)" "$*"; }
die() {
  log "ERROR: $*" >&2
  exit 1
}

# Masks principalId and sourceIPAddress values, also inside JSON-encoded strings.
readonly REDACT_SED='s/((principalId|sourceIPAddress|SenderId)\\*"[[:space:]]*:[[:space:]]*\\*")[^"\\]*/\1REDACTED/g'

# ---------------------------------------------------------------- run setup

_on_exit() {
  local rc=$?
  trap '' INT TERM HUP # cleanup must not be interrupted
  set +e
  if declare -F experiment_cleanup >/dev/null; then
    experiment_cleanup || rc=1
  fi
  rm -f -- "$OUT_DIR"/.env.* # temporary environment files of an interrupted update
  log "finished with exit code $rc; transcript: $TRANSCRIPT"
  exec 1>&3 2>&4
  wait "$TEE_PID" 2>/dev/null
  exit "$rc"
}

# start_run NAME: creates a run directory, starts the transcript, takes the lock.
start_run() {
  command -v jq >/dev/null || die "jq is required"
  command -v mise >/dev/null || die "mise is required"

  RUN_ID=$(date -u +%Y%m%dT%H%M%SZ)-$RANDOM
  RUN_DIR=$OUT_DIR/$1-$RUN_ID
  TRANSCRIPT=$RUN_DIR/transcript.log
  mkdir -p -- "$RUN_DIR"
  # Self-ignoring output directory: nothing under scripts/.out is committed.
  [[ -f $OUT_DIR/.gitignore ]] || printf '*\n' >"$OUT_DIR/.gitignore"

  exec 3>&1 4>&2
  # tee must survive Ctrl-C and friends, or the exit handler dies of SIGPIPE before it can
  # restore anything. SIGINT needs -i: bash resets it for process substitutions.
  exec > >(
    trap '' INT TERM HUP PIPE
    sed -u -E "$REDACT_SED" | tee -i -a -- "$TRANSCRIPT"
  ) 2>&1
  TEE_PID=$!
  trap _on_exit EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP

  # Experiments must run strictly one at a time.
  if command -v flock >/dev/null; then
    exec 9>"$OUT_DIR/.lock"
    flock -n 9 || die "another experiment script is running (lock: $OUT_DIR/.lock)"
  fi
  log "run $1 $RUN_ID; output directory: $RUN_DIR"
}

# ---------------------------------------------------------------- AWS wrappers

awsq() { (cd -- "$REPO_DIR" && exec mise exec -- aws --region "$REGION" --output json "$@"); }

# Prints the command and its raw output; result also in AWS_OUT. Stops on any error.
aws_call() {
  local rc=0
  log "\$ mise exec -- aws --region $REGION --output json $(printf '%q ' "$@")"
  AWS_OUT=$(awsq "$@") || rc=$?
  if [[ -n $AWS_OUT ]]; then printf '%s\n' "$AWS_OUT"; fi
  ((rc == 0)) || die "AWS call '$1 $2' failed with exit code $rc (error shown above); stopping"
}

# Same, without printing (polling, or output that must not be shown).
aws_quiet() {
  local rc=0
  AWS_OUT=$(awsq "$@") || rc=$?
  ((rc == 0)) || die "AWS call '$1 $2' failed with exit code $rc (error shown above); stopping"
}

# ---------------------------------------------------------------- S3 / DynamoDB / Lambda

upload() { # FILE KEY
  aws_call s3api put-object --bucket "$BUCKET" --key "$2" --body "$1" --content-type application/json
}

invoke_async() { # PAYLOAD_FILE RESPONSE_FILE
  aws_call lambda invoke --function-name "$FUNCTION" --invocation-type Event \
    --payload "fileb://$1" "$2"
  [[ $(jq -r '.StatusCode' <<<"$AWS_OUT") == 202 ]] || die "async invoke was not accepted (expected StatusCode 202)"
}

get_item() { # PK
  aws_call dynamodb get-item --table-name "$TABLE" --consistent-read \
    --key "$(jq -cn --arg pk "$1" '{PK: {S: $pk}}')"
  if [[ -z $AWS_OUT ]] || [[ $(jq 'has("Item")' <<<"$AWS_OUT") != true ]]; then
    log "(no item with PK=$1)"
  fi
}

read_counter() { # sets COUNTER
  get_item "$COUNTER_PK"
  COUNTER=$(jq -r '.Item.rejectedCount.N // "0"' <<<"${AWS_OUT:-null}")
  log "rejectedCount = $COUNTER"
}

show_alarms() {
  aws_call cloudwatch describe-alarms --alarm-names "${ALARMS[@]}"
  local found
  found=$(jq '(.MetricAlarms // []) | length' <<<"$AWS_OUT")
  ((found == ${#ALARMS[@]})) || log "WARNING: expected ${#ALARMS[@]} metric alarms, found $found"
  jq -r '.MetricAlarms[]? | "  \(.AlarmName): \(.StateValue) (since \(.StateUpdatedTimestamp))"' <<<"$AWS_OUT"
}

# ---------------------------------------------------------------- logs

# Lambda JSON log format: {"timestamp","level","requestId","message":{msg,...}}.
# Platform records:       {"time","type","record":{"requestId",...}}.
readonly JQ_LOG_DEFS='
  def parsed: ((.message | fromjson? | objects) // {});
  def body: parsed as $p | if ($p.message | type) == "object" then $p.message else $p end;
  def rid: parsed | (.requestId // .record.requestId? // "");
  def outcome: body.msg as $m
    | ["processed", "duplicate, skipped", "processing failed", "invalid input file, nothing processed"]
    | index($m) != null;
'

fetch_logs() { # START_MS [FILTER_PATTERN]; sets LOGS (JSON array sorted by time)
  local args=(logs filter-log-events --log-group-name "$LOG_GROUP" --start-time "$1")
  if [[ -n ${2:-} ]]; then args+=(--filter-pattern "$2"); fi
  aws_quiet "${args[@]}"
  LOGS=$(jq -c '(.events // []) | sort_by(.timestamp)' <<<"$AWS_OUT")
}

print_logs() { # JSON_ARRAY
  if [[ $(jq 'length' <<<"$1") == 0 ]]; then
    log "(no log lines)"
    return
  fi
  jq -r '.[] | "\(.timestamp / 1000 | floor | todate) \(.logStreamName) \(.message | rtrimstr("\n"))"' <<<"$1"
}

# All lines containing MARKER, plus every line of the same request IDs.
correlate_logs() { # MARKER; reads LOGS
  jq -c --arg m "$1" "$JQ_LOG_DEFS"'
    ([.[] | select(.message | contains($m)) | rid | select(. != "")] | unique) as $ids
    | map(select((.message | contains($m)) or (rid as $r | $ids | index($r) != null)))' <<<"$LOGS"
}

count_msg() { # KEY MSG; reads LOGS
  jq --arg k "$1" --arg m "$2" "$JQ_LOG_DEFS"'
    [.[] | select(body.key == $k and body.msg == $m)] | length' <<<"$LOGS"
}

# Waits until every key is processed (or rejected as invalid), or has failed MAX_ATTEMPTS times.
# Sets FAILED_KEYS (keys that never succeeded). Returns 1 on timeout. LOGS holds the last fetch.
wait_for_keys() { # START_MS TIMEOUT_SECONDS KEY...
  local start=$1 timeout=$2 key pending done_ok failed deadline
  shift 2
  deadline=$((SECONDS + timeout))
  while :; do
    fetch_logs "$start"
    pending=0
    FAILED_KEYS=()
    for key in "$@"; do
      done_ok=$(($(count_msg "$key" "processed") + $(count_msg "$key" "invalid input file, nothing processed")))
      failed=$(count_msg "$key" "processing failed")
      if ((done_ok == 0)); then
        if ((failed >= MAX_ATTEMPTS)); then
          FAILED_KEYS+=("$key")
        else
          pending=$((pending + 1))
          if ((failed > 0)); then log "$key: $failed failed attempt(s), waiting for retry"; fi
        fi
      fi
    done
    if ((pending == 0)); then return 0; fi
    if ((SECONDS >= deadline)); then
      log "timed out after ${timeout}s with $pending file(s) without a final outcome"
      return 1
    fi
    log "waiting for logs: $pending of $# file(s) pending"
    sleep "$POLL_SECONDS"
  done
}

# Waits for one uploaded file to be processed successfully, then prints its logs.
require_processed() { # START_MS KEY
  local ok=0
  wait_for_keys "$1" "${LOG_WAIT_SECONDS:-480}" "$2" || ok=1
  print_logs "$(correlate_logs "$2")"
  ((ok == 0 && ${#FAILED_KEYS[@]} == 0)) || die "$2 was not processed; see the log lines above"
  (($(count_msg "$2" "processed") > 0)) || die "$2 was not imported (no 'processed' log line)"
}

# ---------------------------------------------------------------- metrics

metric() { # NAMESPACE NAME STATISTIC START_ISO END_ISO DIMENSION...
  local ns=$1 name=$2 stat=$3 start=$4 end=$5
  shift 5
  aws_call cloudwatch get-metric-statistics --namespace "$ns" --metric-name "$name" \
    --statistics "$stat" --period 60 --start-time "$start" --end-time "$end" --dimensions "$@"
}

print_metrics() { # START_EPOCH END_EPOCH
  local s e fn tb op
  s=$(date -u -d "@$(($1 / 60 * 60))" +%Y-%m-%dT%H:%M:%SZ)
  e=$(date -u -d "@$((($2 / 60 + 1) * 60))" +%Y-%m-%dT%H:%M:%SZ)
  fn="Name=FunctionName,Value=$FUNCTION"
  tb="Name=TableName,Value=$TABLE"
  section "metrics, 1-minute period, $s .. $e (empty Datapoints = nothing published, or not yet)"
  metric AWS/DynamoDB ConsumedWriteCapacityUnits Sum "$s" "$e" "$tb"
  metric AWS/Lambda Invocations Sum "$s" "$e" "$fn"
  metric AWS/Lambda ConcurrentExecutions Maximum "$s" "$e" "$fn"
  metric AWS/Lambda Errors Sum "$s" "$e" "$fn"
  metric AWS/Lambda Throttles Sum "$s" "$e" "$fn"
  metric AWS/DynamoDB WriteThrottleEvents Sum "$s" "$e" "$tb"
  metric AWS/DynamoDB ReadThrottleEvents Sum "$s" "$e" "$tb"
  for op in PutItem UpdateItem GetItem; do
    metric AWS/DynamoDB ThrottledRequests Sum "$s" "$e" "$tb" "Name=Operation,Value=$op"
  done
}

# ---------------------------------------------------------------- counter mode (Lambda env)
# update-function-configuration REPLACES the whole environment map, so the current map is
# always read first and written back with only FLAG changed. Values other than TABLE_NAME
# and FLAG are never printed.

read_env() { # sets ENV_JSON
  aws_quiet lambda get-function-configuration --function-name "$FUNCTION"
  jq -e '.Environment.Error == null and (.Environment.Variables.TABLE_NAME | type) == "string"' \
    >/dev/null <<<"$AWS_OUT" ||
    die "cannot read the complete environment of $FUNCTION (error or TABLE_NAME missing); not changing anything"
  [[ $(jq -r '.LastUpdateStatus // "Successful"' <<<"$AWS_OUT") != InProgress ]] ||
    die "a configuration update of $FUNCTION is still in progress; try again later"
  ENV_JSON=$(jq -cS '.Environment.Variables' <<<"$AWS_OUT")
}

env_mode() { # ENV_JSON
  jq -r --arg f "$FLAG" 'if .[$f] == "true" then "non-atomic" else "atomic" end' <<<"$1"
}

env_with_mode() { # ENV_JSON atomic|non-atomic
  if [[ $2 == non-atomic ]]; then
    jq -cS --arg f "$FLAG" --arg d "$DELAY_VAR" --arg ms "$NON_ATOMIC_DELAY_MS" \
      '.[$f] = "true" | .[$d] = $ms' <<<"$1"
  else
    jq -cS --arg f "$FLAG" --arg d "$DELAY_VAR" 'del(.[$f], .[$d])' <<<"$1"
  fi
}

describe_env() { # ENV_JSON
  log "$(jq -r --arg f "$FLAG" --arg d "$DELAY_VAR" \
    '"TABLE_NAME=\(.TABLE_NAME) \($f)=\(.[$f] // "<absent>") \($d)=\(.[$d] // "<absent>") (other variables, not shown: \(del(.TABLE_NAME, .[$f], .[$d]) | length))"' \
    <<<"$1") => counter mode: $(env_mode "$1")"
}

# Writes the whole map, waits for the update to finish and reads it back. Stops on mismatch.
write_env() { # ENV_JSON
  local file rc=0
  file=$(mktemp "$OUT_DIR/.env.XXXXXX") # mode 0600
  jq -c '{Variables: .}' <<<"$1" >"$file"
  log "\$ aws lambda update-function-configuration --function-name $FUNCTION --environment file://<temp file>"
  awsq lambda update-function-configuration --function-name "$FUNCTION" --environment "file://$file" \
    --query '{LastModified: LastModified, LastUpdateStatus: LastUpdateStatus, RevisionId: RevisionId}' || rc=$?
  rm -f -- "$file"
  ((rc == 0)) || die "update-function-configuration failed (error shown above)"
  aws_call lambda wait function-updated --function-name "$FUNCTION"
  read_env
  [[ $ENV_JSON == "$1" ]] || die "environment after the update differs from the requested one"
  describe_env "$ENV_JSON"
}
