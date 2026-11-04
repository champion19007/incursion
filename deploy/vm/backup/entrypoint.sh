#!/bin/sh
# Starts cron for the nightly backup, or runs backup.sh / restore.sh directly:
#   docker compose run --rm backup backup          # one backup now
#   docker compose run --rm backup restore latest --yes
set -eu

case "${1:-cron}" in
  cron)
    schedule="${BACKUP_CRON:-15 2 * * *}"
    # busybox crond does not pass the container environment to jobs, so save it to a
    # root-only file that the job sources. It never leaves the container.
    umask 077
    export -p > /run/backup.env
    echo "$schedule . /run/backup.env; /usr/local/bin/backup.sh > /proc/1/fd/1 2>&1" > /etc/crontabs/root
    echo "backup: cron schedule '$schedule' (UTC), keeping ${BACKUP_KEEP_DAYS:-14} days"
    exec crond -f -l 8
    ;;
  backup)
    shift
    exec /usr/local/bin/backup.sh "$@"
    ;;
  restore)
    shift
    exec /usr/local/bin/restore.sh "$@"
    ;;
  *)
    exec "$@"
    ;;
esac
