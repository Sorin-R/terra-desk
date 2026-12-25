#!/usr/bin/env bash
# Sourced in the disposable release project after the owner has been provisioned.
for unit in infra/systemd/terra-desk-{backup,monitor}.service; do
  grep -qx 'Environment=HOME=/root' "$unit"
done
source scripts/live-ops.sh
(
  export DESK_PRIVATE="$work/test-private" DESK_DOMAIN=desk.example.test
  root="$work/automatic"
  mkdir -m 700 "$root" "$DESK_PRIVATE"
  printf 'example only\n' > "$DESK_PRIVATE/settings"
  (umask 077; openssl rand -hex 32 > "$work/credential")
  desk_scheduled_backup "$root" "$work/credential"
  name=$(desk_latest "$root")
  desk_backup_valid "$root"
  # Test rotation and stale/corrupted archives using disposable copies only.
  old=desk-20000101T000000Z-12345678
  cp -r "$root/$name" "$root/$old"
  touch -d '16 days ago' "$root/$old"
  mkdir "$root/unrelated"
  desk_rotate "$root"
  [[ ! -e "$root/$old" && -d "$root/unrelated" ]]
  touch -d '32 hours ago' "$root/$name/verified.sha256"
  if desk_backup_valid "$root"; then exit 1; fi
  touch "$root/$name/verified.sha256"
  # Isolate the monitor from external networks and production.
  dc() { echo "$3"; }
  docker() { echo healthy; }
  curl() { echo '{"ok":true}'; }
  desk_monitor "$root"
  grep -qx OK "$root/status"
  report_file="$DESK_PRIVATE/health/status.json"
  grep -q '"copyAt":null' "$report_file"
  grep -Fq '"failed":[]' "$report_file"
  if printf 'bad\n' | desk_confirm_copy "$root"; then exit 1; fi
  if printf '%064d\n' 0 | desk_confirm_copy "$root"; then exit 1; fi
  cut -d' ' -f1 "$root/$name/verified.sha256" | desk_confirm_copy "$root"
  desk_monitor "$root"
  grep -Eq '"copyAt":[0-9]+' "$report_file"
  if grep -Eq 'sha256|desk-[0-9]|terra-desk.tar|[a-f0-9]{64}' "$report_file"; then exit 1; fi
  echo 'earlier-archive' > "$root/copy-confirmed"
  desk_monitor "$root"
  grep -q '"copyAt":null' "$report_file"
  echo 'PASS backup receipt, previous copy detection and redacted dashboard snapshot'
  printf 'changed' >> "$root/$name/terra-desk.tar.gpg"
  docker() { echo unhealthy; }
  curl() { return 1; }
  if desk_monitor "$root"; then exit 1; fi
  grep -qx 'FAIL db api hostinger sent-sync pilot-reply meta archive https' "$root/status"
  grep -q '"backupAt":null' "$report_file"
  grep -q '"archive"' "$report_file"
  echo 'PASS scheduled restore, rotation, stale backup, damaged archive and outage detection'
)
