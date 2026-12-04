#!/usr/bin/env bash
# LibreRoute one-line installer (Docker).
#
#   curl -fsSL https://raw.githubusercontent.com/jctog/free-llm-api/main/docs/install.sh | bash
#
# Creates ~/libreroute with a docker-compose.yml and a .env holding a freshly
# generated ENCRYPTION_KEY, pulls the image and starts the container. Re-running
# is safe: an existing .env (and its encryption key) is kept, and the container
# is updated to the latest image.
set -euo pipefail

REPO_RAW="https://raw.githubusercontent.com/jctog/free-llm-api/main"
DIR="${LIBREROUTE_DIR:-$HOME/libreroute}"

say() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "Docker is required: https://docs.docker.com/get-docker/"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required (the 'docker compose' command)."
command -v curl >/dev/null 2>&1 || die "curl is required."

mkdir -p "$DIR"
cd "$DIR"

say "Downloading docker-compose.yml into $DIR"
curl -fsSL "$REPO_RAW/docker-compose.yml" -o docker-compose.yml.new
# The image is pulled, never built here: drop the build: block so compose does
# not look for a Dockerfile next to it.
awk '
  /^    build:/ { skip = 1; next }
  skip && /^      / { next }
  { skip = 0; print }
' docker-compose.yml.new > docker-compose.yml
rm -f docker-compose.yml.new

if [ -f .env ]; then
  say "Keeping the existing .env (and its encryption key)"
else
  if command -v openssl >/dev/null 2>&1; then
    KEY="$(openssl rand -hex 32)"
  else
    KEY="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  fi
  umask 077
  printf 'ENCRYPTION_KEY=%s\nPORT=3001\n' "$KEY" > .env
  say "Created .env with a new encryption key (back it up: without it, stored provider keys cannot be read)"
fi

say "Pulling the latest image and starting LibreRoute"
docker compose pull
docker compose up -d

PORT="$(grep -E '^PORT=' .env | cut -d= -f2 || true)"
say "LibreRoute is running: http://localhost:${PORT:-3001}"
echo "Add your provider keys on the Keys page; each one links to the provider's signup page."
