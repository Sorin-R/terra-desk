#!/usr/bin/env bash
# Disposable projects on the GitHub-hosted integration runner only.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
unset COMPOSE_FILE
export DESK_CONNECTIONS_HOME="$(mktemp -d "$RUNNER_TEMP/desk-web-XXXXXXXX")"
export COMPOSE_PROFILES=reply-test
for kind in forms chat setup; do
  export COMPOSE_PROJECT_NAME="terra-test-$kind-$(openssl rand -hex 4)"
  export PILOT_TEST_PROJECT="$COMPOSE_PROJECT_NAME"
  if [[ "$kind" == setup ]]; then
    export DESK_PORT=14311 DB_PORT=15433 MAILPIT_PORT=18311
    spec=tests/zz-setup.spec.ts
  elif [[ "$kind" == forms ]]; then
    export DESK_PORT=14337 DB_PORT=15437 MAILPIT_PORT=18337
    spec=tests/forms.spec.ts
  else
    export DESK_PORT=14336 DB_PORT=15436 MAILPIT_PORT=18336
    spec=tests/website-chat.spec.ts
  fi
  [[ -z "$(docker compose ps -aq)" && -z "$(docker volume ls -q --filter "name=$COMPOSE_PROJECT_NAME")" ]]
  trap 'docker compose down --volumes' EXIT
  docker compose up -d --build --wait api reply-test mailpit
  npx --no-install playwright test "$spec"
  docker compose down --volumes
  trap - EXIT
done
