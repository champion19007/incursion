#!/usr/bin/env bash
# Upgrades a Docker install from one image to another with the real `incursion upgrade`, on
# throwaway volumes, and checks the data survives; then upgrades to a broken image and checks
# it rolls back:
#   deploy/docker/upgrade-test.sh OLD_IMAGE NEW_IMAGE
set -euo pipefail

OLD=${1:?usage: upgrade-test.sh OLD_IMAGE NEW_IMAGE}
NEW=${2:?usage: upgrade-test.sh OLD_IMAGE NEW_IMAGE}
PORT=${SMOKE_PORT:-8088}
ORIGIN=http://localhost:$PORT
# A local registry, so `incursion upgrade` pulls versions as it would from GHCR.
REGISTRY=localhost:5055
export INCURSION_IMAGE_REPO=$REGISTRY/incursion
WORK=$(mktemp -d)
cp "$(dirname "$0")"/{docker-compose.yml,Caddyfile,incursion,.env.example} "$WORK/"
cd "$WORK"
export COMPOSE_PROJECT_NAME=incursion-upgrade

cleanup() {
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
  docker rm -f incursion-upgrade-registry >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

step() { printf '\n== %s\n' "$*"; }
fail() { echo "FAIL: $*" >&2; docker compose logs --tail 60 app >&2 || true; exit 1; }
call() { curl -sS -o body.json -w '%{http_code}' -H 'content-type: application/json' -H "authorization: Bearer ${TOKEN:-}" "$@"; }
running() { docker inspect -f '{{.Image}}' "$(docker compose ps -q app)"; }

step "registry with old, new and broken versions"
docker run -d --name incursion-upgrade-registry -p 5055:5000 registry:2 >/dev/null
for _ in $(seq 1 30); do curl -fsS "http://$REGISTRY/v2/" >/dev/null 2>&1 && break; sleep 1; done
docker tag "$OLD" "$REGISTRY/incursion:old"
docker tag "$NEW" "$REGISTRY/incursion:new"
# Starts, then never answers its health check.
printf 'FROM %s\nENTRYPOINT ["sleep", "infinity"]\n' "$NEW" | docker build -q -t "$REGISTRY/incursion:broken" - >/dev/null
for tag in old new broken; do docker push -q "$REGISTRY/incursion:$tag" >/dev/null; done

sed -e "s#^APP_ORIGIN=.*#APP_ORIGIN=$ORIGIN#" -e "s#^SITE_ADDRESS=.*#SITE_ADDRESS=:80#" \
  -e "s#^INSTANCE_ADMIN_EMAILS=.*#INSTANCE_ADMIN_EMAILS=admin@example.com#" \
  -e "s#^INCURSION_IMAGE=.*#INCURSION_IMAGE=$REGISTRY/incursion:old#" -e "s#^HTTP_PORT=.*#HTTP_PORT=$PORT#" \
  -e "s#^HTTPS_PORT=.*#HTTPS_PORT=$((PORT + 1))#" .env.example >.env
mkdir backups && chmod 777 backups

step "old version, with data"
docker compose pull -q
./incursion start || fail "old version did not start"
[ "$(call -d '{"email":"admin@example.com","password":"upgrade-test-password-1"}' "$ORIGIN/api/auth/signup")" = 201 ] \
  || fail "sign-up: $(cat body.json)"
TOKEN=$(sed -n 's/.*"token":"\([^"]*\)".*/\1/p' body.json)
[ "$(call -d '{"slug":"upgrade-check","name":"Upgrade check"}' "$ORIGIN/api/workspaces")" = 201 ] \
  || fail "create workspace: $(cat body.json)"

check_data() {
  [ "$(call -d '{"email":"admin@example.com","password":"upgrade-test-password-1"}' "$ORIGIN/api/auth/login")" = 200 ] \
    || fail "login $1: $(cat body.json)"
  TOKEN=$(sed -n 's/.*"token":"\([^"]*\)".*/\1/p' body.json)
  [ "$(call "$ORIGIN/api/workspaces")" = 200 ] && grep -q '"upgrade-check"' body.json || fail "workspace missing $1: $(cat body.json)"
  # Opening the workspace runs any new migrations on its database.
  [ "$(call "$ORIGIN/api/workspaces/upgrade-check/snapshot")" = 200 ] || fail "snapshot $1: $(cat body.json)"
}
check_data "before the upgrade"

step "upgrade to the new version"
./incursion upgrade new || fail "upgrade failed"
[ "$(running)" = "$(docker image inspect -f '{{.Id}}' "$REGISTRY/incursion:new")" ] || fail "not running the new version"
ls backups/incursion-*.tar.gz >/dev/null 2>&1 || fail "no backup before the upgrade"
check_data "after the upgrade"
if docker image inspect "$REGISTRY/incursion:old" >/dev/null 2>&1; then fail "the old version's image was left behind"; fi

step "a broken version rolls back"
new_id=$(running)
if INCURSION_HEALTH_WAIT=40 ./incursion upgrade broken; then fail "upgrade to a broken version reported success"; fi
[ "$(running)" = "$new_id" ] || fail "did not roll back to the working version"
grep -q "^INCURSION_IMAGE=$REGISTRY/incursion:new$" .env || fail ".env not restored: $(grep INCURSION_IMAGE .env)"
check_data "after the rollback"

printf '\nPASS\n'
