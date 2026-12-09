#!/usr/bin/env bash
# Install Incursion on a Linux server with Docker:
#   curl -fsSL https://raw.githubusercontent.com/champion19007/incursion/main/deploy/docker/install.sh | sudo bash
# Asks for the address and the admin's email, then starts everything. Re-running it keeps .env.
set -euo pipefail

DIR=${INCURSION_DIR:-/opt/incursion}
SOURCE=${INCURSION_SOURCE:-https://raw.githubusercontent.com/champion19007/incursion/main/deploy/docker}

die() { echo "error: $*" >&2; exit 1; }
ask() { local value; read -r -p "$1" value </dev/tty; echo "${value:-$2}"; }

[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"
[ "$(uname -s)" = Linux ] || die "this installer is for Linux; elsewhere, use Docker Compose with the files in $SOURCE"

if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  echo "Installing Docker (https://get.docker.com)..."
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker >/dev/null 2>&1 || true

# Run from a checkout: use its files. Piped from curl: fetch them.
here=$([ -n "${BASH_SOURCE[0]:-}" ] && cd "$(dirname "${BASH_SOURCE[0]}")" && pwd || true)
mkdir -p "$DIR/backups"
cd "$DIR"
for file in docker-compose.yml Caddyfile incursion .env.example; do
  if [ -n "$here" ] && [ -f "$here/$file" ]; then
    [ "$here" = "$DIR" ] || cp "$here/$file" "$file"
  else
    curl -fsSL "$SOURCE/$file" -o "$file"
  fi
done
chmod +x incursion
# The image runs as uid 10001; it writes backups here.
chown 10001 backups
ln -sf "$DIR/incursion" /usr/local/bin/incursion

if [ ! -f .env ]; then
  echo
  domain=$(ask "Domain people will open (e.g. pm.example.com; empty = http://this-server-ip): " "")
  admin=$(ask "Admin email (may sign up even while sign-up is closed): " "")
  [ -n "$admin" ] || die "an admin email is needed"
  cp .env.example .env
  if [ -n "$domain" ]; then
    origin=https://$domain site=$domain
  else
    origin=http://$(curl -fsS -m 5 https://api.ipify.org || hostname -I | awk '{print $1}') site=:80
  fi
  sed -i -e "s#^APP_ORIGIN=.*#APP_ORIGIN=$origin#" -e "s#^SITE_ADDRESS=.*#SITE_ADDRESS=$site#" \
    -e "s#^INSTANCE_ADMIN_EMAILS=.*#INSTANCE_ADMIN_EMAILS=$admin#" .env
  chmod 600 .env
fi

docker compose pull
incursion start
cat <<EOF

Next:
  1. Open $(sed -n 's/^APP_ORIGIN=//p' .env) and sign up with the admin email.
  2. Email is off until you set MAIL_MODE=resend and RESEND_API_KEY in $DIR/.env
     (then: incursion restart). Until then, sign-in links appear in: incursion logs
  3. Check everything with: incursion doctor
Backups go to $DIR/backups daily. Copy them off this server too.
EOF
