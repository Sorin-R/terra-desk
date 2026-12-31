#!/usr/bin/env bash
# Called by the host operator with a locally built candidate. No container gets Docker access.
set -euo pipefail
umask 077
old=$1 next=$2 image=$3
[[ $old =~ ^[0-9a-f]{40}$ && $next =~ ^[0-9a-f]{40}$ ]]
test "$(git rev-parse HEAD)" = "$old"
git merge-base --is-ancestor "$old" "$next"
test -z "$(git status --porcelain)"
eval "$(sed '/^case /,$d' scripts/live.sh | sed '/^cd /d')"
services=(api hostinger meta sent-sync pilot-reply)
db=$(dc ps -q db)
test -n "$db"
current=$(docker inspect -f '{{.Config.Image}}' "$(dc ps -q api)")
[[ $current =~ ^terra-desk(-community)?-live-app:local$ ]]
prev="${current%:local}:previous"
expected=$(git show "$next:package.json" | python3 -c 'import sys,json;print(json.load(sys.stdin)["version"])')
verify() {
 local id name
 id=$(docker image inspect -f '{{.Id}}' "$1") || return 1
 test "$(dc ps -q db)" = "$db" || return 1
 for name in db "${services[@]}"; do
   test "$(docker inspect -f '{{.State.Health.Status}}' "$(dc ps -q "$name")")" = healthy || return 1
   if [[ $name != db ]];then
     test "$(docker inspect -f '{{.Image}}' "$(dc ps -q "$name")")" = "$id" || return 1
   fi
 done
 curl -fsS --retry 3 --max-time 15 "https://$DESK_DOMAIN/health" | grep -Fxq '{"ok":true}' || return 1
}
safe(){
 local sql="SELECT (SELECT count(*) FROM pilot_reply WHERE state IN ('approved','sending'))+(SELECT count(*) FROM inbox_delivery WHERE state::text IN ('approved','sending','processing'))"
 test "$(dc exec -T db psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d desk -c "$sql" </dev/null)" = 0
}
restart(){
 dc up -d --no-deps --no-build --force-recreate --wait --wait-timeout 180 "${services[@]}" </dev/null
}
rollback(){
 local rc=$?
 trap - EXIT INT TERM
 if [[ $rc == 0 ]];then exit 0;fi
 set +e
 docker tag "$prev" "$current" || exit 21
 if [[ "$(git rev-parse HEAD)" == "$next" && -z "$(git status --porcelain)" ]];then git reset --keep "$old" || exit 21;fi
 if [[ $started == 1 ]];then restart || exit 21;fi
 if [[ "$(git rev-parse HEAD)" == "$old" ]] && verify "$prev";then exit 20;fi
 exit 21
}
verify "$current"
safe
docker image inspect "$image" >/dev/null
if [[ ${DESK_PRECHECKED_BACKUP:-} != yes ]]; then
 systemctl start terra-desk-backup.service </dev/null
fi
(
 cd /var/backups/terra-desk
 read -r name <latest
 [[ "$name" =~ ^desk-[0-9]{8}T[0-9]{6}Z-[a-zA-Z0-9]{8}$ ]]
 test "$(cat status)" = OK
 test "$(stat -c %Y "$name/verified.sha256")" -ge "$(( $(date +%s)-1200 ))"
 cd "$name"
 sha256sum --check --status verified.sha256
)
safe
test "$(git rev-parse HEAD)" = "$old"
test -z "$(git status --porcelain)"
docker tag "$current" "$prev"
started=0
trap rollback EXIT
trap 'exit 1' TERM INT
git merge --ff-only "$next"
docker tag "$image" "$current"
started=1
restart
verify "$image"
test "$(dc exec -T api node -p "require('./package.json').version" </dev/null)" = "$expected"
test "$(dc exec -T api node --import tsx apps/api/owner.ts status </dev/null)" = browser
curl -fsS --max-time 15 "https://$DESK_DOMAIN/help/index.html" | grep -F 'How to use Terra Desk' >/dev/null
test "$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "https://$DESK_DOMAIN/v1/agent/updates")" = 401
test "$(git rev-parse HEAD)" = "$next"
test -z "$(git status --porcelain)"
systemctl start terra-desk-monitor.service </dev/null
test "$(systemctl show -p Result --value terra-desk-monitor.service)" = success
trap - EXIT TERM INT
