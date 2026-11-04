# Nightly Postgres backups to S3-compatible storage (Cloudflare R2).
# Same major version as the postgres service so pg_dump/pg_restore match the server.
# Multi-arch: postgres:*-alpine and Alpine's aws-cli exist for amd64 and arm64.
FROM postgres:15.7-alpine

RUN apk add --no-cache aws-cli tzdata

COPY backup.sh restore.sh entrypoint.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/backup.sh /usr/local/bin/restore.sh /usr/local/bin/entrypoint.sh

# Replace the postgres server entrypoint: this container only runs cron.
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["cron"]
