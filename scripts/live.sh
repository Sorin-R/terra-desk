#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
unset COMPOSE_PROFILES COMPOSE_FILE COMPOSE_PROJECT_NAME PILOT_TEST_PROJECT LOCALAPPDATA DESK_CONNECTIONS_HOME
export DESK_PRIVATE="$HOME/.config/terra-desk-community" DESK_PORT=14321 MESSENGER_APP_ID="${MESSENGER_APP_ID:-}"
export DESK_DOMAIN=desk.example.test
if [[ -f "$DESK_PRIVATE/domain" ]]; then
  DESK_DOMAIN=$(< "$DESK_PRIVATE/domain")
  [[ "$DESK_DOMAIN" =~ ^([a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$ ]] || { echo 'Invalid desk domain'; exit 1; }
fi
files=(-f compose.yaml -f compose.live.yaml)
if [[ -f "$DESK_PRIVATE/live-https" ]]; then files+=(-f compose.live-https.yaml); fi
dc() {
  docker compose --project-name terra-desk-community-live --env-file scripts/trial.env "${files[@]}" \
    --profile hostinger --profile pilot-reply --profile meta "$@"
}
dc config --quiet </dev/null
case "${1:-status}" in
  scheduled-backup)
    source scripts/live-ops.sh
    desk_scheduled_backup /var/backups/terra-desk /etc/terra-desk-ops/passphrase ;;
  confirm-copy)
    source scripts/live-ops.sh
    desk_confirm_copy /var/backups/terra-desk ;;
  monitor)
    source scripts/live-ops.sh
    desk_monitor /var/backups/terra-desk ;;
  build) dc build migrate ;;
  init) dc up -d --wait db; dc run --rm --no-deps -T migrate ;;
  stage) dc up -d --no-deps --wait api ;;
  publish)
    [[ "$DESK_DOMAIN" != desk.example.test ]] || { echo "Set your domain in $DESK_PRIVATE/domain before publishing."; exit 1; }
    [[ "$(dc exec -T api node --import tsx apps/api/owner.ts status)" == browser ]]
    files=(-f compose.yaml -f compose.live.yaml -f compose.live-https.yaml)
    dc up -d --no-deps --wait api meta
    touch "$DESK_PRIVATE/live-https"
    ;;
  install-forms)
    [[ -f "$DESK_PRIVATE/live-https" ]] || { echo 'Requires a published Terra Desk installation.'; exit 1; }
    [[ "$(dc exec -T api node --import tsx apps/api/owner.ts status)" == browser ]]
    dc build migrate
    dc run --rm --no-deps -T migrate
    dc up -d --no-deps --wait --wait-timeout 180 api
    echo "Open https://$DESK_DOMAIN/forms/ and select a business."
    ;;
  start|update)
    [[ -f "$DESK_PRIVATE/live-https" ]] || { echo 'Publish the verified live desk first.' >&2; exit 1; }
    if [[ "$1" == update ]]; then dc build migrate; fi
    dc up -d --wait --wait-timeout 240 api meta hostinger sent-sync pilot-reply
    ;;
  status) dc ps ;;
  backup-check)
    [[ -f "$DESK_PRIVATE/live-https" ]] || exit 1
    source scripts/vps-recovery.sh
    backup_check "${2:-interactive}"
    ;;
  stop) dc stop ;;
  reset-owner)
    mode() { dc exec -T api node --import tsx apps/api/owner.ts status; }
    source scripts/owner-prompt.sh
    [[ "$(mode)" == browser ]]
    ;;
  *) echo 'Usage: bash scripts/live.sh [build|init|stage|publish|install-forms|start|update|status|backup-check|reset-owner|stop]' >&2; exit 2 ;;
esac
