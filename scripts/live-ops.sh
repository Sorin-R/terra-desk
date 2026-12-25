# Sourced by live.sh. Run as the same OS account that owns the live project.
# The dedicated directory contains encrypted data only. A failed rehearsal
# never advances the pointer used by the off-site copy.
desk_latest() {
  local root=$1 name
  [[ -f "$root/latest" && ! -L "$root/latest" ]] || return 1
  read -r name < "$root/latest" || return 1
  [[ "$name" =~ ^desk-[0-9]{8}T[0-9]{6}Z-[a-zA-Z0-9]{8}$ ]] || return 1
  [[ -d "$root/$name" && ! -L "$root/$name" && -s "$root/$name/verified.sha256" &&
     -s "$root/$name/terra-desk.tar.gpg" && ! -L "$root/$name/terra-desk.tar.gpg" ]] || return 1
  printf '%s\n' "$name"
}
desk_backup_valid() (
  local root=$1 name age
  name=$(desk_latest "$root") || exit 1
  cd "$root/$name" || exit 1
  age=$(($(date +%s) - $(stat -c %Y verified.sha256))) || exit 1
  (( age >= 0 && age < 30 * 3600 )) || exit 1
  grep -Eq '^[a-f0-9]{64}  terra-desk\.tar\.gpg$' verified.sha256 || exit 1
  sha256sum --check --status verified.sha256
)
desk_rotate() (
  set -eu
  local root=$1 current d
  current=$(desk_latest "$root")
  while IFS= read -r -d '' d; do
    [[ "$d" != "$current" && "$d" =~ ^desk-[0-9]{8}T[0-9]{6}Z-[a-zA-Z0-9]{8}$ ]] || continue
    [[ -s "$root/$d/verified.sha256" && ! -L "$root/$d" ]] || continue
    rm -f -- "$root/$d/terra-desk.tar.gpg" "$root/$d/verified.sha256"
    rmdir -- "$root/$d"
  done < <(find "$root" -mindepth 1 -maxdepth 1 -type d -mmin +20160 -printf '%f\0')
)
desk_scheduled_backup() (
  set -euo pipefail
  set +x
  umask 077
  local root=$1 credential=$2 dest file
  [[ -d "$root" && ! -L "$root" && -f "$credential" && ! -L "$credential" ]]
  [[ $(stat -c %u:%a "$root") == "$EUID:700" && $(stat -c %u:%a "$credential") == "$EUID:600" ]]
  exec 9>"$root/backup.lock"
  flock -n 9
  dest=$(mktemp -d "$root/desk-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
  source scripts/vps-recovery.sh
  backup_check --passphrase-stdin "$dest" < "$credential" > /dev/null
  file=terra-desk.tar.gpg
  (cd "$dest" && sha256sum "$file" > verified.sha256)
  printf '%s\n' "${dest##*/}" > "$root/.latest.new"
  mv -fT -- "$root/.latest.new" "$root/latest"
  desk_backup_valid "$root"
  desk_rotate "$root"
  echo 'Encrypted backup and isolated recovery checks passed.'
)
# Run on the server only after the operator has verified the downloaded bytes.
# A receipt belongs to a single backup. No filenames or hashes reach the API.
desk_confirm_copy() (
  set -euo pipefail
  set +x
  umask 077
  local root=$1 name digest next
  IFS= read -r digest || exit 1
  [[ "$digest" =~ ^[a-f0-9]{64}$ ]] || exit 1
  name=$(desk_latest "$root") || exit 1
  [[ "$(<"$root/$name/verified.sha256")" == "$digest  terra-desk.tar.gpg" ]] || exit 1
  (cd "$root/$name" && sha256sum --check --status verified.sha256) || exit 1
  next=$(mktemp "$root/.copy.XXXXXXXX") || exit 1
  printf '%s\n' "$name" > "$next" && mv -fT -- "$next" "$root/copy-confirmed"
)
desk_health_snapshot() (
  set -euo pipefail
  local root=$1 free=$2 report=$3 dir="${DESK_PRIVATE:?}/health"
  local name next fault sep='' backup=null copied=null stamp
  [[ "$free" =~ ^[0-9]+$ ]] || free=0
  if [[ " $report " != *' archive '* ]] && name=$(desk_latest "$root"); then
    backup=$(stat -c %Y "$root/$name/verified.sha256") || exit 1
    if [[ -f "$root/copy-confirmed" && ! -L "$root/copy-confirmed" && "$(<"$root/copy-confirmed")" == "$name" ]]; then
      stamp=$(stat -c %Y "$root/copy-confirmed") || exit 1
      if (( stamp >= backup )); then copied=$stamp; fi
    fi
  fi
  [[ ! -L "$dir" ]] || exit 1
  mkdir -p "$dir" && chmod 755 "$dir" || exit 1
  next=$(mktemp "$dir/.status.XXXXXXXX") || exit 1
  {
    printf '{"checkedAt":%d,"freeKiB":%d,"backupAt":%s,"copyAt":%s,"failed":[' "$(date +%s)" "$free" "$backup" "$copied"
    for fault in $report; do
      case "$fault" in
        db|api|hostinger|sent-sync|pilot-reply|meta|disk|archive|https) printf '%s"%s"' "$sep" "$fault"; sep=, ;;
        *) exit 1 ;;
      esac
    done
    printf ']}\n'
  } > "$next" || exit 1
  chmod 644 "$next" && mv -fT -- "$next" "$dir/status.json"
)
desk_monitor() (
  set -euo pipefail
  umask 077
  local root=$1 svc id state free report='' next
  for svc in db api hostinger sent-sync pilot-reply meta; do
    id=$(dc ps -q "$svc" </dev/null 2>/dev/null) || id=''
    state=$(docker inspect --format '{{.State.Health.Status}}' "$id" 2>/dev/null) || state=''
    [[ "$state" == healthy ]] || report+=" $svc"
  done
  free=$(df -Pk "$root" | awk 'NR == 2 {print $4}') || free=0
  (( free > 5242880 )) || report+=' disk'
  desk_backup_valid "$root" || report+=' archive'
  curl -fsS --max-time 15 "https://$DESK_DOMAIN/health" 2>/dev/null | grep -Fx '{"ok":true}' >/dev/null || report+=' https'
  next=$(mktemp "$root/.status.XXXXXXXX")
  if [[ -n "$report" ]]; then
    printf 'FAIL%s\n' "$report" > "$next"
  else
    echo OK > "$next"
  fi
  mv -fT -- "$next" "$root/status"
  desk_health_snapshot "$root" "$free" "$report" || exit 1
  cat "$root/status"
  [[ -z "$report" ]]
)
