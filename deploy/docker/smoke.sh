#!/usr/bin/env bash
# End-to-end check of the Docker kit with a given image, on throwaway volumes:
#   deploy/docker/smoke.sh incursion:test
# Starts the stack on http://localhost:8088, signs up, backs up, restarts, restores, cleans up.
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

step "doctor"
./incursion doctor || true

printf '\nPASS\n'
