#!/usr/bin/env bash
# Deletes all Lab 4 resources. Run manually, with credentials that are allowed to delete
# (the deployment user is not). Order: bucket, table, queue, alarms, function,
# managed policy and role, log group.
#
# Safe to re-run: resources that are already gone are skipped. Any other error
# (AccessDenied included) stops the script.
#
# Usage: ./cleanup.sh
#   POLICY_ARNS="arn:... arn:..."  delete exactly these customer-managed policies instead
#                                  of the ones discovered on the role / saved by an
#                                  earlier run
#
# The AWS profile is the one exported by mise (`mise exec -- aws`).

set -Eeuo pipefail
export AWS_PAGER=""

REPO_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
readonly REPO_DIR
readonly REGION=us-east-1
readonly ACCOUNT=551162198290
readonly BUCKET=chnu-serverless-ratushniak-s3-1
readonly TABLE=lab4-db
readonly QUEUE=lab4-failures-queue
readonly ALARMS=(lab4-lambda-errors-alarm lab4-dynamodb-throttles-alarm)
readonly FUNCTION=lab4-master-registry
readonly ROLE=lab4-master-registry-role-qo3hhdo9
readonly LOG_GROUP=/aws/lambda/lab4-master-registry
# Policy ARNs are remembered here, because they cannot be discovered once detached.
readonly STATE_FILE=$REPO_DIR/scripts/.out/cleanup-policy-arns.txt

log() { printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() {
  log "ERROR: $*" >&2
  exit 1
}

command -v jq >/dev/null || die "jq is required"
command -v mise >/dev/null || die "mise is required"

ERR_FILE=$(mktemp)
PAYLOAD_FILE=$(mktemp)
trap 'rm -f -- "$ERR_FILE" "$PAYLOAD_FILE"' EXIT

awsq() { (cd -- "$REPO_DIR" && exec mise exec -- aws --region "$REGION" --output json "$@"); }

# must ARGS...: run, result in OUT, stop on any error.
must() {
  if ! OUT=$(awsq "$@" 2>"$ERR_FILE"); then
    cat -- "$ERR_FILE" >&2
    die "aws $1 $2 failed"
  fi
}

# exists CODES ARGS...: 0 = success (result in OUT), 1 = failed with one of the "not found"
# error codes; any other error stops the script. Never call it inside $(...).
exists() {
  local codes=$1
  shift
  if OUT=$(awsq "$@" 2>"$ERR_FILE"); then return 0; fi
  if grep -Eq "An error occurred \(($codes)\)" "$ERR_FILE"; then return 1; fi
  cat -- "$ERR_FILE" >&2
  die "aws $1 $2 failed"
}

# jq over OUT, treating empty CLI output as {}.
out_jq() {
  local json=$OUT
  [[ -n $json ]] || json='{}'
  jq "$@" <<<"$json"
}

# ------------------------------------------------------------------ read-only preflight

must sts get-caller-identity
caller_account=$(out_jq -r '.Account')
[[ $caller_account == "$ACCOUNT" ]] || die "credentials belong to account $caller_account, expected $ACCOUNT"
log "caller: $(out_jq -r '.Arn')"

role_exists=0
attached=()
if exists NoSuchEntity iam get-role --role-name "$ROLE"; then
  role_exists=1
  must iam list-attached-role-policies --role-name "$ROLE"
  mapfile -t attached < <(out_jq -r '.AttachedPolicies[]?.PolicyArn')
fi

# Customer-managed policies of this account only; AWS-managed ones are never candidates.
is_own_policy() { [[ $1 == "arn:aws:iam::$ACCOUNT:policy/"* ]]; }

candidates=()
if [[ -n ${POLICY_ARNS:-} ]]; then
  read -r -a candidates <<<"${POLICY_ARNS//$'\n'/ }"
  for arn in "${candidates[@]}"; do
    is_own_policy "$arn" || die "POLICY_ARNS: '$arn' is not a customer-managed policy of account $ACCOUNT"
  done
else
  saved=()
  if [[ -f $STATE_FILE ]]; then mapfile -t saved <"$STATE_FILE"; fi
  for arn in "${attached[@]}" "${saved[@]}"; do
    if is_own_policy "$arn" && [[ " ${candidates[*]} " != *" $arn "* ]]; then
      candidates+=("$arn")
    fi
  done
fi

# policy_usage ARN: sets USAGE to "missing", "free" (only this role or nothing) or "shared".
policy_usage() {
  local arn=$1 others
  if ! exists NoSuchEntity iam get-policy --policy-arn "$arn"; then
    USAGE=missing
    return
  fi
  if (($(out_jq -r '.Policy.PermissionsBoundaryUsageCount // 0') > 0)); then
    USAGE=shared
    return
  fi
  must iam list-entities-for-policy --policy-arn "$arn"
  others=$(out_jq --arg r "$ROLE" \
    '[(.PolicyUsers[]?), (.PolicyGroups[]?), (.PolicyRoles[]? | select(.RoleName != $r))] | length')
  if ((others > 0)); then USAGE=shared; else USAGE=free; fi
}

printf '\nThe following will be PERMANENTLY DELETED in account %s, region %s:\n' "$ACCOUNT" "$REGION"
printf '  S3 bucket (all objects, versions, delete markers): %s\n' "$BUCKET"
printf '  DynamoDB table: %s\n' "$TABLE"
printf '  SQS queue (with its messages): %s\n' "$QUEUE"
printf '  CloudWatch alarms: %s\n' "${ALARMS[*]}"
printf '  Lambda function: %s\n' "$FUNCTION"
printf '  IAM role: %s%s\n' "$ROLE" "$( ((role_exists)) || printf ' (already gone)')"
printf '  CloudWatch log group: %s\n' "$LOG_GROUP"
printf '  IAM customer-managed policies:\n'
for arn in "${candidates[@]}"; do
  policy_usage "$arn"
  case $USAGE in
    free) printf '    delete: %s\n' "$arn" ;;
    shared) printf '    KEEP (also used elsewhere): %s\n' "$arn" ;;
    missing) printf '    already gone: %s\n' "$arn" ;;
  esac
done
if ((${#candidates[@]} == 0)); then
  printf '    none found. If the lab policy was already detached, abort and set POLICY_ARNS.\n'
fi
for arn in "${attached[@]}"; do
  if [[ " ${candidates[*]} " != *" $arn "* ]]; then
    printf '  Only detached from the role, NOT deleted: %s\n' "$arn"
  fi
done

[[ -t 0 ]] || die "confirmation requires an interactive terminal"
printf '\nType the exact bucket name to confirm: '
read -r answer
[[ $answer == "$BUCKET" ]] || die "confirmation does not match; nothing was deleted"

if ((${#candidates[@]} > 0)); then
  mkdir -p -- "$(dirname -- "$STATE_FILE")"
  [[ -f $REPO_DIR/scripts/.out/.gitignore ]] || printf '*\n' >"$REPO_DIR/scripts/.out/.gitignore"
  printf '%s\n' "${candidates[@]}" >"$STATE_FILE"
fi

# ------------------------------------------------------------------ 1. S3 bucket

empty_bucket() {
  local count total=0
  while :; do
    # One page (at most 1000 entries) at a time, always from the beginning.
    must s3api list-object-versions --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT" \
      --max-keys 1000 --no-paginate
    out_jq -c '{Quiet: true, Objects: ([(.Versions[]?), (.DeleteMarkers[]?)]
      | map({Key, VersionId}) | .[:1000])}' >"$PAYLOAD_FILE"
    count=$(jq '.Objects | length' "$PAYLOAD_FILE")
    ((count > 0)) || break
    must s3api delete-objects --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT" \
      --delete "file://$PAYLOAD_FILE"
    # delete-objects succeeds even when individual deletions fail.
    if (($(out_jq '(.Errors // []) | length') > 0)); then
      out_jq '.Errors' >&2
      die "some objects could not be deleted"
    fi
    total=$((total + count))
    log "deleted $total object versions / delete markers"
  done

  must s3api list-multipart-uploads --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT"
  local uploads key id
  uploads=$(out_jq -r '.Uploads[]? | [.Key, .UploadId] | @base64')
  for upload in $uploads; do
    key=$(base64 -d <<<"$upload" | jq -r '.[0]')
    id=$(base64 -d <<<"$upload" | jq -r '.[1]')
    log "aborting incomplete multipart upload of $key"
    exists NoSuchUpload s3api abort-multipart-upload --bucket "$BUCKET" --key "$key" --upload-id "$id" \
      --expected-bucket-owner "$ACCOUNT" || true
  done
}

log "1/7 S3 bucket $BUCKET"
if exists '404|NoSuchBucket' s3api head-bucket --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT"; then
  empty_bucket
  must s3api delete-bucket --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT"
  log "bucket deleted"
else
  log "bucket already gone"
fi

# ------------------------------------------------------------------ 2. DynamoDB table

log "2/7 DynamoDB table $TABLE"
if exists ResourceNotFoundException dynamodb describe-table --table-name "$TABLE"; then
  if [[ $(out_jq -r '.Table.TableStatus') != DELETING ]]; then
    must dynamodb delete-table --table-name "$TABLE"
  fi
  must dynamodb wait table-not-exists --table-name "$TABLE"
  log "table deleted"
else
  log "table already gone"
fi

# ------------------------------------------------------------------ 3. SQS queue

# Deleting the queue also discards its messages; no separate purge is needed.
log "3/7 SQS queue $QUEUE"
readonly NO_QUEUE='AWS\.SimpleQueueService\.NonExistentQueue|QueueDoesNotExist'
if exists "$NO_QUEUE" sqs get-queue-url --queue-name "$QUEUE" --queue-owner-aws-account-id "$ACCOUNT"; then
  queue_url=$(out_jq -r '.QueueUrl')
  if exists "$NO_QUEUE" sqs delete-queue --queue-url "$queue_url"; then
    log "queue deleted"
  else
    log "queue already gone"
  fi
else
  log "queue already gone"
fi

# ------------------------------------------------------------------ 4. alarms

log "4/7 CloudWatch alarms"
for alarm in "${ALARMS[@]}"; do
  must cloudwatch describe-alarms --alarm-names "$alarm"
  if (($(out_jq '[(.MetricAlarms[]?), (.CompositeAlarms[]?)] | length') == 0)); then
    log "alarm $alarm already gone"
  elif exists 'ResourceNotFound|ResourceNotFoundException' cloudwatch delete-alarms --alarm-names "$alarm"; then
    log "alarm $alarm deleted"
  else
    log "alarm $alarm already gone"
  fi
done

# ------------------------------------------------------------------ 5. Lambda function

log "5/7 Lambda function $FUNCTION"
if exists ResourceNotFoundException lambda get-function-configuration --function-name "$FUNCTION"; then
  must lambda delete-function --function-name "$FUNCTION"
  log "function deleted"
else
  log "function already gone"
fi

# ------------------------------------------------------------------ 6. IAM policy and role

log "6/7 IAM managed policies and role $ROLE"
if ((role_exists)); then
  # Detach everything (detaching never deletes a policy).
  for arn in "${attached[@]}"; do
    if exists NoSuchEntity iam detach-role-policy --role-name "$ROLE" --policy-arn "$arn"; then
      log "detached $arn"
    fi
  done
fi

for arn in "${candidates[@]}"; do
  policy_usage "$arn"
  case $USAGE in
    missing) log "policy already gone: $arn" ;;
    shared) log "KEPT, used elsewhere: $arn" ;;
    free)
      # Non-default versions must be deleted before the policy.
      must iam list-policy-versions --policy-arn "$arn"
      versions=$(out_jq -r '.Versions[]? | select(.IsDefaultVersion | not) | .VersionId')
      for version in $versions; do
        if exists NoSuchEntity iam delete-policy-version --policy-arn "$arn" --version-id "$version"; then
          log "deleted version $version of $arn"
        fi
      done
      if exists NoSuchEntity iam delete-policy --policy-arn "$arn"; then
        log "deleted policy $arn"
      fi
      ;;
  esac
done

if ((role_exists)); then
  must iam list-role-policies --role-name "$ROLE"
  inline=$(out_jq -r '.PolicyNames[]?')
  for name in $inline; do
    if exists NoSuchEntity iam delete-role-policy --role-name "$ROLE" --policy-name "$name"; then
      log "deleted inline policy $name"
    fi
  done
  if exists NoSuchEntity iam delete-role --role-name "$ROLE"; then
    log "role deleted"
  fi
else
  log "role already gone"
fi

# ------------------------------------------------------------------ 7. log group

log "7/7 log group $LOG_GROUP"
if exists ResourceNotFoundException logs delete-log-group --log-group-name "$LOG_GROUP"; then
  log "log group deleted"
else
  log "log group already gone"
fi

rm -f -- "$STATE_FILE"
log "cleanup complete. Tomorrow: check Cost Explorer and Billing -> Free tier."
