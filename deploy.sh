#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

COMPOSE_FILE="${COMPOSE_FILE:-compose.yaml}"

if docker compose version >/dev/null 2>&1; then
    COMPOSE=(docker compose)
else
    echo "Docker Compose v2 plugin ('docker compose') is required." >&2
    exit 1
fi

usage() {
    cat <<'EOF'
Usage: ./deploy.sh <command>

Commands:
  init       Create .env from .env.example without overwriting an existing file
  config     Validate the Docker Compose configuration
  build      Build or rebuild the application image
  up         Build and start folio in the background (default)
  down       Stop and remove the folio container
  restart    Rebuild and restart folio
  logs       Follow folio logs
  status     Show container status
  shell      Open a shell in the running container

Environment variables:
  COMPOSE_FILE  Compose file(s) to use (default: compose.yaml; colon-separated for multiple)
EOF
}

read_env_value() {
    local key="$1"
    local line val
    line="$(grep -E "^${key}=" .env | tail -n 1 || true)"
    val="${line#*=}"
    val="${val%$'\r'}"
    if [[ "$val" =~ ^\"(.*)\"$ ]]; then
        val="${BASH_REMATCH[1]}"
    elif [[ "$val" =~ ^\'(.*)\'$ ]]; then
        val="${BASH_REMATCH[1]}"
    fi
    printf '%s' "$val"
}

ensure_env() {
    if [[ ! -f .env ]]; then
        cp .env.example .env
        chmod 600 .env
        echo "Created .env from .env.example. Set AUTH_SECRET before starting folio." >&2
    fi

    local auth_secret
    auth_secret="$(read_env_value AUTH_SECRET)"
    if [[ -z "$auth_secret" || "${#auth_secret}" -lt 32 ]]; then
        echo "AUTH_SECRET is missing or shorter than 32 characters in .env." >&2
        echo "Generate one with 'openssl rand -base64 48' and set AUTH_SECRET in .env first." >&2
        exit 1
    fi
}

compose() {
    local -a files=()
    local f
    IFS=':' read -r -a files <<< "$COMPOSE_FILE"
    local -a args=()
    for f in "${files[@]}"; do
        args+=(-f "$f")
    done
    "${COMPOSE[@]}" "${args[@]}" "$@"
}

command_name="${1:-up}"
case "$command_name" in
    init)
        if [[ -e .env ]]; then
            echo ".env already exists; leaving it unchanged."
        else
            cp .env.example .env
            chmod 600 .env
            echo "Created .env. Set AUTH_SECRET (at least 32 chars) before running ./deploy.sh up."
        fi
        ;;
    config)
        ensure_env
        compose config -q
        echo "Compose configuration is valid."
        ;;
    build)
        ensure_env
        compose build
        ;;
    up)
        ensure_env
        mkdir -p "$(read_env_value FOLIO_DATA_DIR || echo ./data)" "$(read_env_value FOLIO_BACKUP_DIR || echo ./backups)" 2>/dev/null || mkdir -p ./data ./backups
        compose config -q
        compose up -d --build
        echo "folio is running in the background. Use './deploy.sh logs' to follow logs."
        ;;
    down)
        compose down
        ;;
    restart)
        ensure_env
        mkdir -p "$(read_env_value FOLIO_DATA_DIR || echo ./data)" "$(read_env_value FOLIO_BACKUP_DIR || echo ./backups)" 2>/dev/null || mkdir -p ./data ./backups
        compose config -q
        compose up -d --build --force-recreate
        ;;
    logs)
        compose logs -f --tail=200 folio
        ;;
    status)
        compose ps
        ;;
    shell)
        compose exec folio /bin/sh
        ;;
    help|-h|--help)
        usage
        ;;
    *)
        echo "Unknown command: $command_name" >&2
        usage >&2
        exit 2
        ;;
esac
