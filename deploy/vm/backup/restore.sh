#!/bin/sh
# Restore a dump made by backup.sh. Replaces the whole database PGDATABASE.
#
#   restore.sh list                       # show available dumps
#   restore.sh latest --yes               # newest dump in the bucket
#   restore.sh <dump name> --yes          # e.g. plane-20261104T021500Z.dump
#   restore.sh /path/to/file.dump --yes   # local file
#
# Stop api, worker and live first (README: "Restore"); open connections are terminated.
set -eu

: "${PGDATABASE:?PGDATABASE is not set}"
bucket="${BACKUP_S3_BUCKET:-${AWS_S3_BUCKET_NAME:-}}"
prefix="${BACKUP_S3_PREFIX:-backups/postgres}"
export AWS_DEFAULT_REGION="${AWS_REGION:-auto}"
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

s3() { aws --endpoint-url "${AWS_S3_ENDPOINT_URL:?AWS_S3_ENDPOINT_URL is not set}" "$@"; }
log() { echo "restore: $*"; }

target="${1:-}"
confirm="${2:-}"

if [ -z "$target" ]; then
  sed -n '2,10p' "$0"
  exit 2
fi

if [ "$target" = "list" ]; then
  s3 s3 ls "s3://${bucket:?AWS_S3_BUCKET_NAME is not set}/$prefix/" | sort
  exit 0
fi

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

if [ -f "$target" ]; then
  file="$target"
else
  if [ "$target" = "latest" ]; then
    listing="$(s3 s3 ls "s3://${bucket:?AWS_S3_BUCKET_NAME is not set}/$prefix/")"
    target="$(printf '%s\n' "$listing" | awk '{print $4}' | grep '\.dump$' | sort | tail -n 1 || true)"
    [ -n "$target" ] || { log "no dumps found in s3://$bucket/$prefix/"; exit 1; }
  fi
  file="$workdir/$target"
  log "downloading s3://$bucket/$prefix/$target"
  s3 s3 cp --only-show-errors "s3://${bucket:?AWS_S3_BUCKET_NAME is not set}/$prefix/$target" "$file"
fi

pg_restore --list "$file" > /dev/null

if [ "$confirm" != "--yes" ]; then
  log "this replaces database '$PGDATABASE' on ${PGHOST:-localhost}. Re-run with --yes to continue."
  exit 3
fi

log "recreating database '$PGDATABASE'"
psql --dbname=postgres --set=ON_ERROR_STOP=1 --quiet \
  --command="DROP DATABASE IF EXISTS \"$PGDATABASE\" WITH (FORCE);" \
  --command="CREATE DATABASE \"$PGDATABASE\";"

log "restoring $(basename "$file")"
pg_restore --dbname="$PGDATABASE" --no-owner --no-acl --exit-on-error --single-transaction "$file"
log "done. Start the services again: docker compose up -d"
