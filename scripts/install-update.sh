#!/usr/bin/env bash
# Run only from the operator's systemd worker. Preserve the installation's own commits.
set -euo pipefail
umask 077
tag=$1 sha=$2
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && $sha =~ ^[0-9a-f]{40}$ ]]
dir=${DESK_UPDATE_DIR:?}
read -r base <"$dir/upstream"
[[ $base =~ ^[0-9a-f]{40}$ ]]
old=$(git rev-parse HEAD)
test -z "$(git status --porcelain)"
tmp=$(mktemp -d)
cleanup(){
 git worktree remove --force "$tmp/source" >/dev/null 2>&1 || true
 rm -rf -- "$tmp"
}
trap cleanup EXIT
export GIT_TERMINAL_PROMPT=0
url=https://github.com/Sorin-R/terra-desk.git
git init -q --bare "$tmp/repo"
upstream(){ git --git-dir="$tmp/repo" "$@"; }
upstream fetch --no-tags "$url" "refs/tags/$tag"
test "$(upstream rev-parse 'FETCH_HEAD^{commit}')" = "$sha"
upstream merge-base --is-ancestor "$base" "$sha"
# Migrations, operator code, dependencies and infrastructure require an operator review.
upstream diff --no-renames --name-only -z "$base" "$sha" > "$tmp/files"
while IFS= read -r -d '' f;do
 case "$f" in
  apps/*|packages/*|package.json|package-lock.json|docs/*|.github/*|tests/*|*.md) ;;
  *) echo "Non-application change requires review";exit 1 ;;
 esac
 case "$f" in packages/database/*|apps/*/package.json|packages/*/package.json)exit 1;;esac
done < "$tmp/files"
umask 022
git worktree add --detach "$tmp/source" "$old"
upstream diff --binary --no-renames "$base" "$sha" -- apps packages package.json package-lock.json > "$tmp/changes"
git -C "$tmp/source" apply --index "$tmp/changes"
python3 - "$tmp/source" "$tag" <<'PY'
import json,sys
from pathlib import Path
for name in ('package.json','package-lock.json'):
    before=json.loads(Path(name).read_text())
    after=json.loads((Path(sys.argv[1])/name).read_text())
    if name=='package.json' and after['version']!=sys.argv[2][1:]:
        raise SystemExit('Release version mismatch')
    for data in (before, after):
        data.pop('version',None)
        if name=='package-lock.json':
            data['packages'][''].pop('version',None)
    if before!=after:
        raise SystemExit('Manifest changes require operator review')
PY
git -C "$tmp/source" -c user.name='Desk updater' -c user.email='updates@example.invalid' commit -m "Apply approved Terra Desk $tag ($sha)"
next=$(git -C "$tmp/source" rev-parse HEAD)
image="terra-desk-candidate:$sha"
docker build -t "$image" "$tmp/source"
docker run --rm --network none --read-only --tmpfs /tmp:rw,size=64m --entrypoint node "$image" -e "if('v'+require('./package.json').version!=='$tag'||!require('fs').existsSync('apps/dashboard/dist/help/index.html'))process.exit(1)"
bash scripts/apply-image.sh "$old" "$next" "$image"
printf '%s\n' "$sha" > "$dir/.upstream"
mv "$dir/.upstream" "$dir/upstream"
