#!/usr/bin/env bash
# folio 自动更新脚本
#
# 在服务器上手动部署过一次之后（见 docs/deployment.md），运行本脚本安装一个
# systemd timer：每隔 INTERVAL 分钟 pull 一次镜像，镜像 ID 变了才 up -d，
# 没有变化就什么都不做。之后不需要 CI、也不需要 SSH，服务器自己跟着 GHCR 走。
#
# 用法（脚本和 compose.yaml 放在同一目录）：
#   sudo ./auto-update.sh install     # 安装并启动定时器，默认每 5 分钟
#   sudo INTERVAL=10 ./auto-update.sh install
#   sudo ./auto-update.sh uninstall   # 卸载定时器
#   ./auto-update.sh run              # 手动跑一轮检查（timer 实际调用的命令）
#   ./auto-update.sh status           # 看定时器状态和最近日志
#   ./auto-update.sh logs             # 跟踪服务日志
#   ./auto-update.sh daemon           # 不用 systemd，直接后台常驻
#   ./auto-update.sh stop             # 停掉 daemon 模式
#
# 可用环境变量：
#   COMPOSE_DIR   compose.yaml 所在目录（默认脚本自身目录）
#   COMPOSE_FILE  默认 compose.yaml（可用冒号拼接叠加文件，如 compose.yaml:compose.caddy.yaml）
#   INTERVAL      检查间隔，单位分钟，默认 5
#   LOG_FILE      日志文件，默认 <COMPOSE_DIR>/auto-update.log
set -Eeuo pipefail

SELF="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/$(basename -- "${BASH_SOURCE[0]}")"
COMPOSE_DIR="${COMPOSE_DIR:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.yaml}"
INTERVAL="${INTERVAL:-5}"
LOG_FILE="${LOG_FILE:-$COMPOSE_DIR/auto-update.log}"
PID_FILE="${PID_FILE:-$COMPOSE_DIR/auto-update.pid}"
UNIT_DIR="${UNIT_DIR:-/etc/systemd/system}"
SERVICE_NAME="folio-update"
APP_SERVICE="folio"

log() {
    local msg
    msg="$(date '+%Y-%m-%d %H:%M:%S') $*"
    if [[ -n "${LOG_FILE:-}" ]]; then
        printf '%s\n' "$msg" >> "$LOG_FILE"
    fi
    printf '%s\n' "$msg"
}

load_alert_env() {
    local env_file="$COMPOSE_DIR/.env"
    [[ -f "$env_file" ]] || return 0
    local line key val
    while IFS= read -r line || [[ -n "$line" ]]; do
        line="${line%$'\r'}"
        [[ -z "$line" || "$line" == \#* ]] && continue
        [[ "$line" == *=* ]] || continue
        key="${line%%=*}"
        val="${line#*=}"
        key="${key#"${key%%[![:space:]]*}"}"
        key="${key%"${key##*[![:space:]]}"}"
        case "$key" in
            TELEGRAM_ALERT_BOT_TOKEN|TELEGRAM_ALERT_CHAT_ID|ALERT_WEBHOOK_URL|ALERT_WEBHOOK_SECRET|ALLOW_BACKUP_FAILURE)
                if [[ -z "${!key:-}" ]]; then
                    if [[ ( "$val" == \"*\" && "$val" == *\" ) || ( "$val" == \'*\' && "$val" == *\' ) ]]; then
                        val="${val:1:${#val}-2}"
                    fi
                    export "${key}=${val}"
                fi
                ;;
        esac
    done < "$env_file"
}

json_escape() {
    local s="$1"
    s="${s//\\/\\\\}"
    s="${s//\"/\\\"}"
    s="${s//$'\n'/\\n}"
    s="${s//$'\r'/\\r}"
    s="${s//$'\t'/\\t}"
    printf '%s' "$s"
}

notify_alert() {
    local level="$1"
    local text="$2"
    load_alert_env
    if [[ -n "${TELEGRAM_ALERT_BOT_TOKEN:-}" && -n "${TELEGRAM_ALERT_CHAT_ID:-}" ]]; then
        curl -fsS --max-time 8 -X POST \
            "https://api.telegram.org/bot${TELEGRAM_ALERT_BOT_TOKEN}/sendMessage" \
            -d "chat_id=${TELEGRAM_ALERT_CHAT_ID}" \
            --data-urlencode "text=[${level}] Folio 自动更新: ${text}" \
            >/dev/null 2>&1 || true
    fi
    if [[ -n "${ALERT_WEBHOOK_URL:-}" ]]; then
        local body ts sig
        body="{\"source\":\"folio-auto-update\",\"level\":\"$(json_escape "$level")\",\"message\":\"$(json_escape "$text")\"}"
        local -a extra_headers=()
        if [[ -n "${ALERT_WEBHOOK_SECRET:-}" ]] && command -v openssl >/dev/null 2>&1; then
            ts="$(date +%s)"
            sig="$(printf '%s.%s' "$ts" "$body" | openssl dgst -sha256 -hmac "$ALERT_WEBHOOK_SECRET" -hex 2>/dev/null | awk '{print $NF}')"
            if [[ -n "$sig" ]]; then
                extra_headers+=(-H "x-folio-timestamp: ${ts}" -H "x-folio-signature: sha256=${sig}")
            fi
        fi
        curl -fsS --max-time 8 -X POST "${ALERT_WEBHOOK_URL}" \
            -H "content-type: application/json; charset=utf-8" \
            "${extra_headers[@]}" \
            -d "$body" \
            >/dev/null 2>&1 || true
    fi
}

die() {
    log "error: $*"
    notify_alert "ERROR" "$*"
    exit 1
}

require_compose() {
    local -a files=()
    local f
    IFS=':' read -r -a files <<< "$COMPOSE_FILE"
    for f in "${files[@]}"; do
        [[ -f "$COMPOSE_DIR/$f" ]] || die "compose file not found: $COMPOSE_DIR/$f"
    done
    cd "$COMPOSE_DIR"
}

compose() {
    local -a files=()
    local -a args=()
    local f
    IFS=':' read -r -a files <<< "$COMPOSE_FILE"
    for f in "${files[@]}"; do
        args+=(-f "$f")
    done
    docker compose "${args[@]}" "$@"
}

# 从 compose 配置里读出 folio 服务实际使用的镜像名（会跟着 .env 的 FOLIO_IMAGE 变）。
resolve_image() {
    local image
    image="$(compose config --images "$APP_SERVICE" 2>/dev/null | head -n1)"
    [[ -n "$image" ]] || die "cannot resolve image name for $APP_SERVICE from $COMPOSE_FILE"
    printf '%s' "$image"
}

image_id() {
    docker image inspect "$1" --format '{{.Id}}' 2>/dev/null || true
}

wait_healthy() {
    local deadline=$((SECONDS + 45))
    while (( SECONDS < deadline )); do
        if compose ps --status running --services 2>/dev/null | grep -qx "$APP_SERVICE"; then
            if compose exec -T "$APP_SERVICE" node -e \
                "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
                >/dev/null 2>&1; then
                return 0
            fi
        fi
        sleep 2
    done
    return 1
}

validate_interval() {
    [[ "$INTERVAL" =~ ^[1-9][0-9]*$ ]] || die "INTERVAL must be a positive integer (minutes), got: $INTERVAL"
}

validate_systemd_value() {
    local label="$1" val="$2"
    case "$val" in
        *$'\n'*|*$'\r'*|*\"*)
            die "$label contains unsupported newline or quote characters for systemd unit: $val"
            ;;
    esac
}

rollback_after_failure() {
    local image="$1" old_id="$2" backup_path="$3" reason="$4"
    log "$reason, last logs:"
    compose logs --tail=30 "$APP_SERVICE" 2>&1 | while IFS= read -r line; do log "  $line"; done
    local rollback_note="no previous image to roll back to"
    if [[ -n "$old_id" ]]; then
        log "rolling back $image to previous healthy image $old_id"
        if docker tag "$old_id" "$image" >/dev/null 2>&1 && compose up -d >/dev/null 2>&1; then
            rollback_note="rolled back image to $old_id"
        else
            rollback_note="FAILED to roll back image to $old_id"
        fi
    fi
    if [[ -n "$backup_path" ]]; then
        rollback_note="${rollback_note}; if new DB migrations already ran, stop service and restore pre-update backup: pnpm db:restore ${backup_path}"
    fi
    die "${reason} (${rollback_note})"
}

cmd_run() {
    require_compose
    local lock_file="$COMPOSE_DIR/.auto-update.lock"
    if command -v flock >/dev/null 2>&1; then
        exec 9>"$lock_file"
        flock -n 9 || { log "another run is in progress, skipping"; exit 0; }
    fi

    local image old_id new_id
    image="$(resolve_image)"
    old_id="$(image_id "$image")"

    if ! compose pull --quiet "$APP_SERVICE"; then
        die "pull failed for $image"
    fi

    new_id="$(image_id "$image")"
    [[ -n "$new_id" ]] || die "image $image not present after pull"

    if [[ "$new_id" == "$old_id" ]]; then
        log "no update: $image $new_id"
        exit 0
    fi

    # Pre-update local-only online hot backup while the previous container is still healthy
    load_alert_env
    local backup_path=""
    if compose ps --status running --services 2>/dev/null | grep -qx "$APP_SERVICE"; then
        local backup_out=""
        if backup_out="$(compose exec -T "$APP_SERVICE" pnpm db:backup --local-only 2>&1)"; then
            backup_path="$(printf '%s\n' "$backup_out" | awk '/^backup: / { sub(/^backup: /, ""); print; exit }')"
            log "pre-update backup ready: ${backup_path:-<unknown>}"
        else
            if [[ "${ALLOW_BACKUP_FAILURE:-0}" == "1" ]]; then
                log "warning: pre-update backup failed (continuing because ALLOW_BACKUP_FAILURE=1)"
            else
                log "pre-update backup output: $backup_out"
                die "pre-update backup failed; aborting upgrade to avoid unbacked migrations (set ALLOW_BACKUP_FAILURE=1 to override)"
            fi
        fi
    fi

    log "updating $image: ${old_id:-<absent>} -> $new_id"
    if ! compose up -d; then
        rollback_after_failure "$image" "$old_id" "$backup_path" "docker compose up failed for $APP_SERVICE"
    fi

    # 启动时会自动执行 SQLite 迁移，轮询 /api/health 确认服务就绪。
    sleep 3
    if ! wait_healthy; then
        rollback_after_failure "$image" "$old_id" "$backup_path" "$APP_SERVICE failed healthcheck after update"
    fi

    log "update done: $image"
    # 只清理 7 天以上的悬空层；带标签的镜像全部保留，随时能回滚。
    docker image prune -f --filter until=168h >/dev/null 2>&1 || true
}

write_units() {
    local dir="$1" interval="$2" self="$3" compose_dir="$4" compose_file="$5" log_file="$6"
    validate_systemd_value "SELF" "$self"
    validate_systemd_value "COMPOSE_DIR" "$compose_dir"
    validate_systemd_value "COMPOSE_FILE" "$compose_file"
    validate_systemd_value "LOG_FILE" "$log_file"
    cat > "$dir/$SERVICE_NAME.service" <<EOF
[Unit]
Description=folio image auto update
Documentation=file://$compose_dir/compose.yaml
After=docker.service network-online.target
Wants=network-online.target
Requires=docker.service

[Service]
Type=oneshot
WorkingDirectory=$compose_dir
EnvironmentFile=-$compose_dir/.env
Environment="COMPOSE_DIR=$compose_dir"
Environment="COMPOSE_FILE=$compose_file"
Environment="LOG_FILE=$log_file"
ExecStart="$self" run
TimeoutStartSec=15min
EOF
    cat > "$dir/$SERVICE_NAME.timer" <<EOF
[Unit]
Description=Check folio image every ${interval} minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=${interval}min
AccuracySec=30s
Unit=$SERVICE_NAME.service

[Install]
WantedBy=timers.target
EOF
}

cmd_install() {
    require_compose
    validate_interval
    [[ "$(id -u)" -eq 0 ]] || die "install needs root: sudo $SELF install"
    write_units "$UNIT_DIR" "$INTERVAL" "$SELF" "$COMPOSE_DIR" "$COMPOSE_FILE" "$LOG_FILE"
    systemctl daemon-reload
    systemctl enable --now "$SERVICE_NAME.timer" >/dev/null

    # 立刻先跑一轮，不用等第一个 5 分钟。
    systemctl start "$SERVICE_NAME.service" \
        || log "warning: first check failed, see: journalctl -u $SERVICE_NAME.service -n 50"

    # 服务以 root 运行，日志文件与锁文件会变成 root 所有；交回给执行 sudo 的用户，
    # 这样之后普通用户手动 ./auto-update.sh run 也能写。
    if [[ -n "${SUDO_USER:-}" ]]; then
        if [[ -f "$LOG_FILE" ]]; then
            chown "$SUDO_USER": "$LOG_FILE" 2>/dev/null || true
        fi
        if [[ -f "$COMPOSE_DIR/.auto-update.lock" ]]; then
            chown "$SUDO_USER": "$COMPOSE_DIR/.auto-update.lock" 2>/dev/null || true
        fi
    fi

    log "installed $SERVICE_NAME.timer (every ${INTERVAL}m) for $COMPOSE_DIR/$COMPOSE_FILE"
    log "check now: systemctl list-timers $SERVICE_NAME.timer"
}

cmd_uninstall() {
    [[ "$(id -u)" -eq 0 ]] || die "uninstall needs root: sudo $SELF uninstall"
    systemctl disable --now "$SERVICE_NAME.timer" >/dev/null 2>&1 || true
    rm -f "$UNIT_DIR/$SERVICE_NAME.timer" "$UNIT_DIR/$SERVICE_NAME.service"
    systemctl daemon-reload
    log "removed $SERVICE_NAME.timer"
}

cmd_status() {
    require_compose
    local image
    image="$(resolve_image)"
    printf 'compose:  %s (%s)\n' "$COMPOSE_DIR" "$COMPOSE_FILE"
    printf 'image:    %s\n' "$image"
    printf 'image id: %s\n' "$(image_id "$image" || true)"
    printf 'log file: %s\n\n' "$LOG_FILE"
    if command -v systemctl >/dev/null 2>&1 && systemctl cat "$SERVICE_NAME.timer" >/dev/null 2>&1; then
        systemctl list-timers "$SERVICE_NAME.timer" --no-pager 2>/dev/null || true
    else
        echo "timer: not installed (run: sudo $SELF install)"
    fi
    if [[ -f "$LOG_FILE" ]]; then
        echo
        echo "--- last log lines ---"
        tail -n 15 "$LOG_FILE"
    fi
}

cmd_logs() {
    if command -v systemctl >/dev/null 2>&1 && systemctl cat "$SERVICE_NAME.timer" >/dev/null 2>&1; then
        journalctl -u "$SERVICE_NAME.service" -f -n 50 --no-pager
    else
        tail -f "$LOG_FILE"
    fi
}

cmd_daemon() {
    require_compose
    validate_interval
    if [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
        die "daemon already running (pid $(cat "$PID_FILE"))"
    fi
    log "starting daemon (every ${INTERVAL}m), pid file $PID_FILE"
    setsid bash -c '
        echo $$ > "$1"
        while true; do
            "$2" run >/dev/null 2>&1 || true
            sleep $(( $3 * 60 ))
        done
    ' _ "$PID_FILE" "$SELF" "$INTERVAL" >/dev/null 2>&1 < /dev/null &
    sleep 1
    log "daemon started (pid $(cat "$PID_FILE" 2>/dev/null || echo unknown))"
}

cmd_stop() {
    if [[ -f "$PID_FILE" ]]; then
        local pid
        pid="$(cat "$PID_FILE" 2>/dev/null || true)"
        if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
            kill -- -"$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
            rm -f "$PID_FILE"
            log "daemon stopped"
            return
        fi
        rm -f "$PID_FILE"
    fi
    log "daemon not running"
}

usage() {
    sed -n '2,22p' "$SELF" | sed 's/^# \{0,1\}//'
}

case "${1:-run}" in
    run)       cmd_run ;;
    install)   cmd_install ;;
    uninstall) cmd_uninstall ;;
    status)    cmd_status ;;
    logs)      cmd_logs ;;
    daemon)    cmd_daemon ;;
    stop)      cmd_stop ;;
    help|-h|--help) usage ;;
    *) echo "unknown command: $1" >&2; usage >&2; exit 2 ;;
esac
