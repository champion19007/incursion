#!/usr/bin/env bash
# End-to-end check of the Docker kit with a given image, on throwaway volumes:
#   deploy/docker/smoke.sh incursion:test
# Starts the stack on http://localhost:8088, signs up, backs up, restarts, restores, cleans up.
# With SOAK_MINUTES it then leaves the app idle that long and fails if its disk use keeps growing
# (Linux with sudo; .github/workflows/selfhost-soak.yml).
set -euo pipefail

IMAGE=${1:?usage: smoke.sh IMAGE}
PORT=${SMOKE_PORT:-8088}
ORIGIN=http://localhost:$PORT
WORK=$(mktemp -d)
cp "$(dirname "$0")"/{docker-compose.yml,Caddyfile,incursion,.env.example} "$WORK/"
cd "$WORK"
# Its own project, so `down -v` below can never remove a real install's volumes. Set in the copied
# file, not COMPOSE_PROJECT_NAME: that variable is lost on the way to docker.exe from WSL, and the
# compose file's `name: incursion` would win.
sed -i 's/^name: .*/name: incursion-smoke/' docker-compose.yml
grep -q '^name: incursion-smoke$' docker-compose.yml || { echo "FAIL: could not rename the compose project" >&2; exit 1; }

cleanup() { docker compose down -v --remove-orphans >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

step() { printf '\n== %s\n' "$*"; }
fail() { echo "FAIL: $*" >&2; docker compose logs --tail 60 >&2 || true; exit 1; }
post() { curl -sS -o body.json -w '%{http_code}' -H 'content-type: application/json' -d "$2" "$ORIGIN$1"; }

sed -e "s#^APP_ORIGIN=.*#APP_ORIGIN=$ORIGIN#" -e "s#^SITE_ADDRESS=.*#SITE_ADDRESS=:80#" \
  -e "s#^INSTANCE_ADMIN_EMAILS=.*#INSTANCE_ADMIN_EMAILS=admin@example.com#" \
  -e "s#^INCURSION_IMAGE=.*#INCURSION_IMAGE=$IMAGE#" -e "s#^HTTP_PORT=.*#HTTP_PORT=$PORT#" \
  -e "s#^HTTPS_PORT=.*#HTTPS_PORT=$((PORT + 1))#" .env.example >.env
# The container user (uid 10001) writes here; on a real install, install.sh chowns it.
mkdir backups && chmod 777 backups

step "start"
./incursion start || fail "did not start"
# The proxy may need a moment after its container starts; until then Docker resets the connection.
[ "$(curl -sS --retry 10 --retry-delay 1 --retry-all-errors -o /dev/null -w '%{http_code}' "$ORIGIN/api/health")" = 200 ] || fail "health through the proxy"
grep -qi '<html' <<<"$(curl -fsS "$ORIGIN/")" || fail "web app not served"
# A build file the server does not find comes back as the app's HTML page, which breaks every page using it.
assets=$(docker compose exec -T app ls /app/static/assets)
types=$(sed "s#^#$ORIGIN/assets/#" <<<"$assets" | xargs -n 100 curl -sSI -w '%{content_type} %{url_effective}\n' | grep "$ORIGIN/assets/")
[ "$(wc -l <<<"$types")" -eq "$(wc -l <<<"$assets")" ] || fail "not every build file was checked"
if grep '^text/html' <<<"$types"; then fail "build files served as HTML"; fi

step "sign-up rules"
[ "$(post /api/auth/signup '{"email":"admin@example.com","password":"smoke-test-password-1","displayName":"Admin"}')" = 201 ] \
  || fail "admin sign-up: $(cat body.json)"
grep -q '"isInstanceAdmin":true' body.json || fail "admin is not instance admin: $(cat body.json)"
[ "$(post /api/auth/signup '{"email":"stranger@example.com","password":"smoke-test-password-1"}')" = 403 ] \
  || fail "sign-up should be closed: $(cat body.json)"

step "backup"
./incursion backup || fail "backup"
backup=$(ls -1t backups/incursion-*.tar.gz | head -n 1)
[ -n "$backup" ] || fail "no backup file"
listing=$(tar -tzf "$backup")
grep -q '\.sqlite$' <<<"$listing" || fail "backup has no databases: $listing"
grep -q 'secrets/rsa_signing_key' <<<"$listing" || fail "backup has no secrets"

step "only the newest backups are kept"
for day in 1 2 3 4 5 6 7 8 9; do
  touch -d "$day days ago" "backups/incursion-old$day.tar.gz" "backups/before-restore-old$day.tar.gz"
done
./incursion backup || fail "second backup"
count=$(ls backups/incursion-*.tar.gz | wc -l)
[ "$count" -eq 7 ] || fail "$count backups kept, not 7"
# What a power cut during a backup leaves; checked after the restore, which restarts the container.
mkdir backups/.incursion-cut-off
touch backups/incursion-cut-off.tar.gz.partial

step "data survives a restart"
docker compose restart app >/dev/null
./incursion start >/dev/null || fail "did not come back"
[ "$(post /api/auth/login '{"email":"admin@example.com","password":"smoke-test-password-1"}')" = 200 ] \
  || fail "login after restart: $(cat body.json)"

step "restore"
docker compose stop app backup >/dev/null
docker compose run --rm --no-deps app restore "$(basename "$backup")" || fail "restore"
./incursion start >/dev/null || fail "did not start after restore"
[ "$(post /api/auth/login '{"email":"admin@example.com","password":"smoke-test-password-1"}')" = 200 ] \
  || fail "login after restore: $(cat body.json)"
count=$(ls backups/before-restore-*.tar.gz | wc -l)
[ "$count" -eq 7 ] || fail "$count copies from before a restore kept, not 7"
for _ in $(seq 1 10); do [ -e backups/.incursion-cut-off ] || break; sleep 1; done
if ls -d backups/.incursion-* backups/*.partial >/dev/null 2>&1; then fail "a cut-off backup was left behind"; fi

step "doctor"
./incursion doctor || true

if [ "${SOAK_MINUTES:-0}" -gt 0 ]; then
  step "disk use, idle for $SOAK_MINUTES minutes"
  token=$(sed -n 's/.*"token":"\([^"]*\)".*/\1/p' body.json)
  curl -fsS -o /dev/null -H "authorization: Bearer $token" -H 'content-type: application/json' \
    -d '{"slug":"soak","name":"Soak"}' "$ORIGIN/api/workspaces" || fail "create workspace"
  sed -i 's/^BACKUP_EVERY_HOURS=.*/BACKUP_EVERY_HOURS=1/' .env
  ./incursion restart || fail "restart"
  # Everything Docker stores (images, logs, volumes, the containers' own files) and the backups, in KB.
  used() { { sudo du -xskc /var/lib/docker /var/lib/containerd backups 2>/dev/null || true; } | awk 'END { print $1 }'; }
  # Prove that this sees what the app writes.
  before=$(used)
  docker compose exec -T app sh -c 'head -c 20M /dev/zero >/data/soak-probe'
  seen=$(($(used) - before))
  docker compose exec -T app rm /data/soak-probe
  echo "a 20480 KB file shows as $seen KB"
  [ "$seen" -ge 20000 ] || fail "the disk use reading misses the app's files"
  # The first sixth is for warming up; the rest may add 10 MB.
  for part in 1 2 3 4 5 6; do
    sleep $((SOAK_MINUTES * 10))
    now=$(used)
    [ "$part" -gt 1 ] || first=$now
    echo "after $((SOAK_MINUTES * part / 6)) minutes: $((now / 1024)) MB, $((now - first)) KB more than the first reading"
    docker stats --no-stream --format '  {{.Name}}: {{.MemUsage}}'
  done
  [ "$((now - first))" -le 10240 ] || fail "disk use grew by $((now - first)) KB while idle"
fi

printf '\nPASS\n'
