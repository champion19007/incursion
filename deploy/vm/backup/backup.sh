#!/bin/sh
# pg_dump (custom format, compressed) -> S3-compatible bucket, then delete dumps older
# than BACKUP_KEEP_DAYS. Uses the standard libpq variables (PGHOST, PGUSER, PGPASSWORD,
# PGDATABASE) and the API's storage settings (AWS_S3_ENDPOINT_URL, AWS_ACCESS_KEY_ID,
# AWS_SECRET_ACCESS_KEY, AWS_S3_BUCKET_NAME). Never prints credentials.
set -eu

: "${PGDATABASE:?PGDATABASE is not set}"
: "${AWS_S3_ENDPOINT_URL:?AWS_S3_ENDPOINT_URL is not set}"
: "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID is not set}"
: "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY is not set}"

bucket="${BACKUP_S3_BUCKET:-${AWS_S3_BUCKET_NAME:?AWS_S3_BUCKET_NAME is not set}}"
prefix="${BACKUP_S3_PREFIX:-backups/postgres}"
keep_days="${BACKUP_KEEP_DAYS:-14}"

# R2 needs region "auto" and rejects the newer default checksum headers of aws-cli v2.
export AWS_DEFAULT_REGION="${AWS_REGION:-auto}"
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

s3() { aws --endpoint-url "$AWS_S3_ENDPOINT_URL" "$@"; }
log() { echo "backup: $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="${PGDATABASE}-${stamp}.dump"
workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

log "dumping database '$PGDATABASE'"
pg_dump --format=custom --compress=6 --no-owner --no-acl --file "$workdir/$name"
# Fail before uploading if the archive cannot be read back.
pg_restore --list "$workdir/$name" > /dev/null
size="$(wc -c < "$workdir/$name" | tr -d ' ')"

log "uploading $name ($size bytes) to s3://$bucket/$prefix/"
s3 s3 cp --only-show-errors "$workdir/$name" "s3://$bucket/$prefix/$name"

# Retention: object names carry their UTC date, so no clock on the bucket side is needed.
cutoff="$(date -u -d "@$(( $(date -u +%s) - keep_days * 86400 ))" +%Y%m%d)"
deleted=0
# Assign first: a failed listing must stop the script, not silently skip retention.
listing="$(s3 s3 ls "s3://$bucket/$prefix/")"
for object in $(printf '%s\n' "$listing" | awk '{print $4}'); do
  day="$(echo "$object" | sed -n 's/.*-\([0-9]\{8\}\)T[0-9]\{6\}Z\.dump$/\1/p')"
  if [ -n "$day" ] && [ "$day" -lt "$cutoff" ]; then
    s3 s3 rm --only-show-errors "s3://$bucket/$prefix/$object"
    deleted=$((deleted + 1))
  fi
done
log "done; removed $deleted dump(s) older than $keep_days days (before $cutoff)"
