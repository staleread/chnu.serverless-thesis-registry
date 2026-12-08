# shellcheck shell=bash
# Counter mode is the bundle the function runs: atomic is the production bundle, non-atomic the
# experiment bundle. Both are zipped with fixed timestamps, so rebuilding the same code gives the
# CodeSha256 of the deployed one. Source after scripts/lib.sh.

bundle_file() { # MODE
  case $1 in
    atomic) printf '%s\n' "$REPO_DIR/dist/index.mjs" ;;
    non-atomic) printf '%s\n' "$REPO_DIR/dist/non-atomic-counter/index.mjs" ;;
    *) die "unknown counter mode: $1" ;;
  esac
}

code_sha() { # ZIP
  openssl dgst -sha256 -binary -- "$1" | base64
}

# Builds both bundles into $RUN_DIR/atomic.zip and $RUN_DIR/non-atomic.zip.
build_bundles() {
  local mode dir
  command -v zip >/dev/null || die "zip is required"
  command -v openssl >/dev/null || die "openssl is required"
  log "\$ pnpm build"
  (cd -- "$REPO_DIR" && pnpm --silent build) || die "build failed"
  for mode in atomic non-atomic; do
    dir=$RUN_DIR/bundle-$mode
    mkdir -p -- "$dir"
    cp -- "$(bundle_file "$mode")" "$dir/index.mjs"
    chmod 644 -- "$dir/index.mjs"
    touch -d '1980-01-01T00:00:00Z' -- "$dir/index.mjs"
    (cd -- "$dir" && TZ=UTC zip -q -X "$RUN_DIR/$mode.zip" index.mjs)
    log "$mode bundle: $RUN_DIR/$mode.zip CodeSha256=$(code_sha "$RUN_DIR/$mode.zip")"
  done
}

read_code() { # sets CODE_SHA and FUNCTION_TABLE
  aws_quiet lambda get-function-configuration --function-name "$FUNCTION"
  [[ $(jq -r '.LastUpdateStatus // "Successful"' <<<"$AWS_OUT") != InProgress ]] ||
    die "an update of $FUNCTION is still in progress; try again later"
  CODE_SHA=$(jq -r '.CodeSha256' <<<"$AWS_OUT")
  FUNCTION_TABLE=$(jq -r '.Environment.Variables.TABLE_NAME // ""' <<<"$AWS_OUT")
}

code_mode() { # SHA; needs build_bundles
  local mode
  for mode in atomic non-atomic; do
    if [[ $1 == "$(code_sha "$RUN_DIR/$mode.zip")" ]]; then
      printf '%s\n' "$mode"
      return 0
    fi
  done
  printf 'unknown\n'
}

describe_code() { # SHA
  log "deployed CodeSha256=$1 => counter mode: $(code_mode "$1")"
}

# The presigned URL is not logged.
save_deployed_code() { # FILE
  local url
  aws_quiet lambda get-function --function-name "$FUNCTION"
  url=$(jq -r '.Code.Location' <<<"$AWS_OUT")
  read_code
  (umask 077 && curl -fsS -o "$1" -- "$url") || die "cannot download the deployed code"
  [[ $(code_sha "$1") == "$CODE_SHA" ]] || die "downloaded code does not match the deployed CodeSha256"
  log "saved the deployed code to $1"
}

deploy_zip() { # ZIP
  local expected
  expected=$(code_sha "$1")
  aws_call lambda update-function-code --function-name "$FUNCTION" --zip-file "fileb://$1" \
    --query '{LastModified: LastModified, CodeSha256: CodeSha256, LastUpdateStatus: LastUpdateStatus}'
  aws_call lambda wait function-updated --function-name "$FUNCTION"
  read_code
  [[ $CODE_SHA == "$expected" ]] || die "deployed CodeSha256 differs from $1"
  describe_code "$CODE_SHA"
}
