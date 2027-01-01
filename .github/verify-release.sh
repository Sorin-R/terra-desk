#!/usr/bin/env bash
# Only on a fresh, isolated GitHub-hosted VM. Never point this at a running Desk.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
cd "$(git rev-parse --show-toplevel)"
work="$(mktemp -d "$RUNNER_TEMP/desk-trial-XXXXXXXX")"
# The trial has a throwaway home. Keep the runner’s installed browser available.
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
export HOME="$work/home"
mkdir "$HOME" "$work/old"
unset COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_NAME DESK_PORT DESK_DOMAIN
project="terra-test-owner-$(openssl rand -hex 4)"
fresh=terra-desk-community-trial
for name in "$fresh" "$project"; do
  [[ -z "$(docker ps -aq --filter "label=com.docker.compose.project=$name")" ]]
  [[ -z "$(docker volume ls -q --filter "name=$name")" ]]
done
dc() {
  DESK_PORT=14323 docker compose --env-file scripts/trial.env -p "$project" \
    -f compose.yaml -f compose.trial.yaml "$@"
}
cleanup() {
  dc down --volumes --remove-orphans
  docker compose --env-file scripts/trial.env -p "$fresh" -f compose.yaml -f compose.trial.yaml down --volumes
}
trap cleanup EXIT
bash tests/install-check.sh
python3 -B scripts/test_release_worker.py
npm run build
# Validate the committed archive, including the images used by the application.
python3 - "$work/guide" <<'HANDBOOK'
from pathlib import Path
import json, sys, zipfile
version = json.loads(Path('package.json').read_text())['version']
guide = Path('apps/dashboard/public/help')
out = Path(sys.argv[1])
with zipfile.ZipFile(f'docs/How-to-use-Terra-Desk-v{version}.zip') as archive:
    for name in archive.namelist():
        target = (out / name).resolve()
        if not target.is_relative_to(out.resolve()) or archive.read(name) != (guide / name).read_bytes():
            raise SystemExit('Unexpected or stale handbook file')
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(archive.read(name))
HANDBOOK
node scripts/handbook/check.mjs "$work/guide"
bash scripts/install.sh check
bash scripts/vps.sh install
bash scripts/vps.sh check-install
bash scripts/vps.sh status
DESK_PORT=14320 TEST_DESK_TRIAL=yes npx --no-install playwright test tests/vps-trial.spec.ts
DESK_PORT=14320 npx --no-install playwright test tests/guided-setup.spec.ts tests/system-health.spec.ts tests/billing.spec.ts
bash scripts/vps.sh stop
echo 'PASS fresh installation and private trial sign-in'

# Start from the previous stable release. The same project and volumes are reused.
git archive c6204cbf2adad5d5eed44b8656c61afb8ca527a2 | tar -x -C "$work/old"
(
  cd "$work/old"
  dc up -d --build --wait api
  dc run --rm --no-deps -T sample-inbox
  dc exec -T api node --import tsx scripts/trial-sample.ts
  dc exec -T api node --input-type=module <<'ENROL'
import { TOTP, Secret } from 'otpauth'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
if (Date.now() % 30000 > 24000) await new Promise(r => setTimeout(r, 6100))
const secret = new Secret({size: 20})
const input = ['owner@example.test',randomBytes(24).toString('hex'),secret.base32,new TOTP({secret}).generate(),''].join('\n')
execFileSync('node',['--import','tsx','apps/api/owner.ts','owner'],{input})
ENROL
  dc exec -T api node --import tsx --input-type=module <<'EXISTING'
import { pool,transaction } from './packages/database/runtime.ts'
import { seal } from './packages/database/shadow.ts'
import { randomUUID } from 'node:crypto'
const profile=randomUUID(),invoice=randomUUID(),business=randomUUID()
await transaction(async db=>{
 await db.query("INSERT INTO desk_setup(business,payload) VALUES('main',$1)",[seal({card:{email:'practice@example.test',phone:'',logo:''},step:3,checked:[],finished:false},'setup:main')])
 await db.query("INSERT INTO businesses(id,name) VALUES($1,'Previous studio')",[business])
 await db.query("INSERT INTO billing_profiles(id,business,mode,account) VALUES($1,$2,'sandbox','acct_previous')",[profile,business])
 await db.query("INSERT INTO billing_records(profile,id,kind,payload) VALUES($1,$2,'invoice',$3)",[profile,invoice,seal({id:invoice,kind:'invoice',paid:5000,refunded:0},'bill:'+profile+':'+invoice)])
 await db.query("INSERT INTO billing_events(profile,event,reference) VALUES($1,'evt_previous','in_previous')",[profile])
})
await pool.end()
EXISTING
)
snapshot() {
  dc exec -T db psql -XAt -U postgres -d desk -v ON_ERROR_STOP=1 -c "
    SELECT encode(e.payload,'hex'),encode(browser_login,'hex'),encode(secret,'hex'),
           encode(s.payload,'hex'),encode(r.payload,'hex'),b.event,b.reference
    FROM shadow_enquiries e CROSS JOIN owner_mfa CROSS JOIN desk_setup s
    CROSS JOIN billing_records r JOIN billing_events b USING(profile)
    WHERE e.id='abf8ae0f-9f9e-41be-8835-02e8d17d4a15'"
}
before=$(snapshot)
[[ -n "$before" ]]
source scripts/vps-recovery.sh
# Only random, disposable test passwords are piped to this rehearsal.
openssl rand -hex 32 | backup_check --passphrase-stdin
dc up -d --build --wait api
[[ "$(snapshot)" = "$before" ]]
[[ "$(dc exec -T api node --import tsx apps/api/owner.ts status)" == browser ]]
echo 'PASS upgrade from v0.5.0 with original encrypted enquiry, owner, authenticator, settings and payment'
dc exec -T -e DESK_BILLING_FIXTURE=isolated api node node_modules/vitest/vitest.mjs run tests/billing-database.test.ts --no-cache --configLoader runner --no-fsModuleCache
openssl rand -hex 32 | backup_check --passphrase-stdin
source .github/verify-ops.sh
OWNER_TEST_PROJECT="$project" TEST_RECOVERY=yes TEST_PREPARATION=yes node tests/browser-owner.mjs
