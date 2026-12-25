#!/usr/bin/env bash
# First installation only. Run in Bash or Git Bash from a clean checkout.
set -euo pipefail
cd "$(dirname "$0")/.."
export DESK_PORT=14320 MSYS_NO_PATHCONV=1
unset COMPOSE_PROFILES COMPOSE_FILE COMPOSE_PROJECT_NAME PILOT_TEST_PROJECT MESSENGER_APP_ID LOCALAPPDATA DESK_CONNECTIONS_HOME
project=terra-desk-local-trial
dc() {
  docker compose --env-file scripts/trial.env -p "$project" -f compose.yaml -f compose.trial.yaml "$@"
}
case "${1:-start}" in
  check|start) ;;
  *) echo 'Usage: bash scripts/install.sh [check|start]' >&2; exit 2 ;;
esac
source scripts/install-check.sh
desk_engine
desk_install_checks "$project" fresh
if [[ "${1:-start}" == check ]]; then echo 'Ready for a first installation.'; exit 0; fi
dc up -d --build --wait --wait-timeout 240 api worker qualifier dispatcher intake ||
  desk_fail 'Startup failed. Inspect docker compose ps using the same project and files. Keep the volumes and stop before loading the sample.'
echo 'Trial started. Continue with the two sample commands in the installation guide.'
