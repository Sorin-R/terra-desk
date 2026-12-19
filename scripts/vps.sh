#!/usr/bin/env bash
# Preserve the existing VPS project, database and keys. Never load the checkout's .env.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
if [[ -f "$HOME/.config/terra-desk-community/live-https" ]]; then
  case "${1:-install}" in
    status) exec bash scripts/live.sh status ;;
    stop) ;;
    *) echo 'Live project published. Use scripts/live.sh for live operations. The trial is parked.' >&2; exit 1 ;;
  esac
fi
export DESK_PORT=14320
domain_file="$HOME/.config/terra-desk-community/domain"
export DESK_DOMAIN="${DESK_DOMAIN:-desk.example.test}"
if [[ -f "$domain_file" ]]; then DESK_DOMAIN=$(< "$domain_file"); fi
[[ "$DESK_DOMAIN" =~ ^([a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$ ]] || { echo 'Invalid desk domain'; exit 1; }
export MSYS_NO_PATHCONV=1
unset COMPOSE_PROFILES COMPOSE_FILE COMPOSE_PROJECT_NAME PILOT_TEST_PROJECT MESSENGER_APP_ID LOCALAPPDATA DESK_CONNECTIONS_HOME
command -v docker >/dev/null || { echo 'Install Docker Engine and Docker Compose first.' >&2; exit 1; }
docker compose version >/dev/null
docker info --format '{{.ServerVersion}}' >/dev/null
marker="$HOME/.config/terra-desk-community/trial-https"
stage="$HOME/.config/terra-desk-community/preparing"
overlay=()
if [[ -f "$stage" ]]; then overlay=(-f compose.prepare.yaml); fi
extra=()
if [[ -f "$marker" ]]; then extra=(-f compose.https.yaml); fi
dc() {
  docker compose --project-name terra-desk-community-trial --env-file scripts/trial.env -f compose.yaml -f compose.trial.yaml "${overlay[@]}" "${extra[@]}" "$@"
}
dc config --quiet || { echo 'A current Docker Compose with !override support is required.' >&2; exit 1; }
mode() { dc exec -T api node --import tsx apps/api/owner.ts status; }
check() {
  local expected_stage=trial
  if [[ -f "$stage" ]]; then expected_stage=prepare; fi
  auth=$(mode)
  dc exec -T api node -e '
    const preparing=process.argv[2]==="prepare"
    if(preparing ? (process.env.DESK_VPS_STAGE!=="prepare" || process.env.DESK_REQUIRE_OWNER!=="1" || process.argv[1]!=="browser") : process.env.DESK_TRIAL!=="1")process.exit(1)
    const headers=process.argv[1]==="browser"?{Host:process.env.DESK_DOMAIN,"X-Forwarded-Proto":"https"}:{Host:"127.0.0.1:14320"}
    const http=require("node:http")
    for(const [path,expected] of [["/health",200],["/v1/cases",401],["/",200]]){
      http.get({hostname:"127.0.0.1",port:3000,path,headers},r=>{
        r.resume()
        const stageOK=preparing ? r.headers["x-desk-stage"]==="prepare" : r.headers["x-desk-trial"]==="1"
        if(r.statusCode!==expected || (expected===401 && !stageOK))process.exitCode=1
      }).on("error",()=>process.exitCode=1)
    }' "$auth" "$expected_stage"
  [[ "$(dc port api 3000)" == "127.0.0.1:$DESK_PORT" ]] || { echo "Check dashboard port binding." >&2; exit 1; }
  if [[ -f "$stage" ]]; then
    echo "VPS preparation healthy. Owner login enabled. Connections, AI and sending paused."
  elif [[ "$auth" == browser ]]; then
    echo "Trial healthy. Owner login enabled. Check public HTTPS separately after publishing."
  else
    echo "Trial healthy. Open http://127.0.0.1:$DESK_PORT through the SSH tunnel."
  fi
}
preflight() {
  [[ -f "$marker" ]] || { echo 'Publish the owner dashboard before preparation.' >&2; return 1; }
  [[ "$(mode)" == browser ]] || { echo 'Owner login is required.' >&2; return 1; }
  check
  local services
  services=$(docker ps --filter label=com.docker.compose.project=terra-desk-community-trial --format '{{.Label "com.docker.compose.service"}}')
  if grep -Evq '^(api|db|imap|mailpit|intake|worker|qualifier|dispatcher)$' <<<"$services"; then
    echo 'Unexpected services running. Check project status before continuing.' >&2
    return 1
  fi
  (overlay=(-f compose.prepare.yaml); dc config --quiet)
  dc exec -T db psql -X -v ON_ERROR_STOP=1 -U postgres -d desk -Atc "
    SELECT 'Owner logins: '||count(browser_login) FROM owner_mfa
    UNION ALL SELECT 'Businesses: '||count(*) FROM businesses
    UNION ALL SELECT 'Non-sample enquiries: '||count(*) FROM shadow_enquiries
      WHERE id<>'abf8ae0f-9f9e-41be-8835-02e8d17d4a15';"
  echo 'VPS configuration checked. No connections activated.'
}
prepare() {
  # Build first, while the existing dashboard is still running.
  overlay=(-f compose.prepare.yaml)
  dc config --quiet
  dc build migrate
  mkdir -p "$(dirname "$stage")"
  touch "$stage"
  dc stop intake dispatcher qualifier worker imap mailpit
  dc up -d --wait --wait-timeout 240 api
  check
}
case "${1:-install}" in
  preflight) preflight ;;
  backup-check)
    preflight
    source scripts/vps-recovery.sh
    backup_check
    ;;
  prepare)
    if [[ ! -f "$stage" ]]; then preflight; fi
    prepare
    ;;
  resume-trial)
    [[ -f "$stage" ]] || { echo 'Not in preparation mode.' >&2; exit 1; }
    overlay=()
    dc up -d --wait --wait-timeout 240 api worker qualifier dispatcher intake
    rm -f -- "$stage"
    check
    ;;
  install)
    if [[ -f "$stage" ]]; then prepare; exit 0; fi
    dc up -d --build --wait --wait-timeout 240 api worker qualifier dispatcher intake
    dc run --rm --no-deps -T sample-inbox
    dc exec -T api node --import tsx scripts/trial-sample.ts
    check
    if [[ "$auth" == tunnel ]]; then echo 'For a five-minute login code run bash scripts/vps.sh login'; fi
    ;;
  owner|reset-owner)
    source scripts/owner-prompt.sh
    check
    ;;
  publish)
    [[ "$DESK_DOMAIN" != desk.example.test ]] || { echo "Set DESK_DOMAIN to your HTTPS hostname."; exit 1; }
    [[ "$(mode)" == browser ]] || { echo 'Run bash scripts/vps.sh owner first.'; exit 1; }
    check
    extra=(-f compose.https.yaml)
    dc config --quiet
    mkdir -p "$(dirname "$marker")"
    dc up -d --no-deps --wait api
    touch "$marker"
    check
    echo "Traefik labels applied. Verify https://$DESK_DOMAIN in a browser."
    ;;
  unpublish)
    extra=()
    dc up -d --no-deps --wait api
    rm -f -- "$marker"
    echo 'Terra Desk routing labels removed. Owner authentication remains enabled.'
    ;;
  login)
    [[ "$(mode)" == tunnel ]] || { echo 'Browser login is enabled. Terminal access codes are disabled.'; exit 1; }
    dc exec -T api node --import tsx apps/api/issue.ts
    ;;
  status) dc ps; check ;;
  stop) dc stop ;;
  *) echo 'Usage: bash scripts/vps.sh [install|login|owner|publish|unpublish|reset-owner|preflight|backup-check|prepare|resume-trial|status|stop]' >&2; exit 2 ;;
esac
