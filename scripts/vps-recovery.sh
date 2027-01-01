# Sourced by vps.sh and live-ops.sh. Only the freshly created archive can be rehearsed here.
backup_check() (
  set +x
  set -euo pipefail
  umask 077
  if [[ ${1:-interactive} == --passphrase-stdin ]]; then
    [[ ! -t 0 ]] || { echo 'Pipe the passphrase from a private credential store.' >&2; exit 1; }
  else
    [[ -t 0 && -t 1 ]] || { echo 'Use a private interactive VPS terminal.' >&2; exit 1; }
  fi
  command -v gpg >/dev/null || { echo 'GnuPG is required for encrypted backups.' >&2; exit 1; }
  [[ "$(stat -f -c %T /dev/shm)" == tmpfs ]] || { echo 'Need tmpfs at /dev/shm.' >&2; exit 1; }
  local db keys pg_image key_image work archive sandbox='' phase='initialisation'
  db=$(dc ps -q db </dev/null)
  keys=$(dc ps -aq keys </dev/null)
  [[ -n "$db" && -n "$keys" ]] || { echo 'Missing database or keys container.' >&2; exit 1; }
  pg_image=$(docker inspect --format '{{.Image}}' "$db")
  key_image=$(docker inspect --format '{{.Image}}' "$keys")
  work=$(mktemp -d /dev/shm/terra-desk.XXXXXXXX)
  cleanup_rehearsal() {
    local rc=$?
    trap - EXIT
    if [[ -n "$sandbox" ]]; then docker rm -fv "$sandbox" >/dev/null || rc=1; fi
    rm -f -- "$work"/{database.dump,roles.sql,keys.tar,manifest,private.tar,archive.tar,records,verify.mjs}
    rmdir -- "$work"
    if ((rc)); then echo "Backup check stopped during $phase. Do not switch modes." >&2; fi
    exit "$rc"
  }
  trap cleanup_rehearsal EXIT
  trap 'exit 1' HUP INT TERM
  local pass confirm
  if [[ ${1:-interactive} == --passphrase-stdin ]]; then
    IFS= read -r pass
    pass=${pass%$'\r'}
    confirm=$pass
    [[ "$pass" =~ ^[a-f0-9]{64}$ ]] || exit 1
  else
    IFS= read -rs -p 'New backup passphrase (at least 16 characters): ' pass
    printf '\n'
    IFS= read -rs -p 'Repeat backup passphrase: ' confirm
    printf '\n'
  fi
  [[ ${#pass} -ge 16 && "$pass" == "$confirm" ]] || { echo 'Passphrases must match and have at least 16 characters.' >&2; exit 1; }
  phase='snapshot'
  local counts="SELECT (SELECT count(*) FROM drizzle.__drizzle_migrations),
    (SELECT count(*) FROM businesses), (SELECT count(browser_login) FROM owner_mfa),
    (SELECT count(*) FROM shadow_enquiries)"
  local before
  before=$(docker exec "$db" psql -XAt -v ON_ERROR_STOP=1 -U postgres -d desk -c "$counts")
  docker exec "$db" pg_dump -U postgres -Fc -d desk > "$work/database.dump"
  docker exec "$db" pg_dumpall -U postgres --roles-only > "$work/roles.sql"
  docker run --rm --network none --read-only --volumes-from "$keys:ro" --entrypoint tar \
    "$key_image" -C /secrets -cf - . > "$work/keys.tar"
  printf 'Version: 1\nCheckout: %s\nDatabase image: %s\nCounts: %s\n' \
    "$(git rev-parse HEAD)" "$pg_image" "$before" > "$work/manifest"
  local dir private_hash='' archive_files=(database.dump roles.sql keys.tar manifest)
  if [[ -n "${2:-}" ]]; then
    [[ $1 == --passphrase-stdin && -d "$2" && -d "$DESK_PRIVATE" && ! -L "$DESK_PRIVATE" ]]
    [[ -z "$(find "$DESK_PRIVATE" ! -type f ! -type d -print -quit)" ]]
    phase='private configuration'
    dir=$2
    tar -C "$DESK_PRIVATE" -cf "$work/private.tar" .
    private_hash=$(sha256sum "$work/private.tar")
    archive_files+=(private.tar)
  else
    dir=$(mktemp -d "$HOME/terra-desk-backup-$(date -u +%Y%m%d-%H%M%S)-XXXXXXXX")
  fi
  tar -C "$work" -cf "$work/archive.tar" "${archive_files[@]}"
  archive="$dir/terra-desk.tar.gpg"
  phase='encryption'
  # With --no-options, GnuPG may not initialise its home on first use.
  local keyring="${GNUPGHOME:-$HOME/.gnupg}"
  if [[ ! -d "$keyring" ]]; then mkdir -p -m 700 -- "$keyring"; fi
  local gpg_args=(--no-options --batch --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0)
  printf '%s\n' "$pass" | gpg "${gpg_args[@]}" --symmetric --cipher-algo AES256 \
    --output "$archive" "$work/archive.tar"
  unset pass
  rm -f -- "$work"/{database.dump,roles.sql,keys.tar,manifest,private.tar,archive.tar}
  phase='archive verification'
  printf '%s\n' "$confirm" | gpg "${gpg_args[@]}" --output "$work/archive.tar" --decrypt "$archive"
  unset confirm
  tar -C "$work" -xf "$work/archive.tar" "${archive_files[@]}"
  if [[ -n "$private_hash" ]]; then
    printf '%s\n' "$private_hash" | sha256sum --check --status
    tar -tf "$work/private.tar" >/dev/null
  fi
  rm -f -- "$work/archive.tar"
  echo 'Archive decrypted. Starting isolated PostgreSQL restore.'
  phase='isolated database start'
  # No host ports, source mounts, external network or application workers.
  sandbox=$(docker run -d --network none --log-driver none --memory 768m --cpus 1 \
    --tmpfs /var/lib/postgresql/data:rw,size=384m --env POSTGRES_USER=restore_check \
    --env POSTGRES_DB=desk --env POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 \
    --entrypoint sh "$pg_image" -ec 'export POSTGRES_PASSWORD=$(cat /proc/sys/kernel/random/uuid)
      exec docker-entrypoint.sh postgres -c listen_addresses=127.0.0.1')
  for attempt in {1..60}; do
    if docker exec "$sandbox" pg_isready -q -h 127.0.0.1 -U restore_check -d desk; then break; fi
    sleep 1
  done
  docker exec "$sandbox" pg_isready -q -h 127.0.0.1 -U restore_check -d desk
  phase='database restore'
  local psql=(docker exec -i "$sandbox" psql -XqAt -v ON_ERROR_STOP=1 -U restore_check -d desk)
  "${psql[@]}" < "$work/roles.sql" >/dev/null 2>&1
  docker exec -i "$sandbox" pg_restore -U restore_check --exit-on-error -d desk \
    < "$work/database.dump" >/dev/null 2>&1
  phase='restored data and keys'
  local restored
  restored=$("${psql[@]}" -c "$counts" </dev/null)
  [[ "$restored" == "$before" ]] || { echo 'Counts changed. Retry when the dashboard is quiet.' >&2; exit 1; }
  docker exec -i "$sandbox" sh -ec '
    mkdir /dev/shm/desk-keys
    cd /dev/shm/desk-keys
    tar xf -
    for role in postgres api intake qualifier dispatcher shadow worker meta; do
      path=$role
      if [ "$role" = postgres ]; then path=admin; fi
      PGPASSWORD=$(cat "$path/password") psql -Xqw -h 127.0.0.1 -U "$role" -d desk -c "SELECT 1" >/dev/null
    done
  ' < "$work/keys.tar"
  "${psql[@]}" -c "SELECT 'owner',encode(browser_login,'hex'),encode(secret,'hex') FROM owner_mfa
    UNION ALL SELECT 'agent-settings',encode(payload,'hex'),'' FROM agent_config WHERE payload IS NOT NULL
    UNION ALL SELECT 'agent-settings:' || id,encode(payload,'hex'),'' FROM businesses WHERE id <> 'main' AND payload IS NOT NULL
    UNION ALL SELECT id::text,encode(payload,'hex'),'' FROM shadow_enquiries" \
    </dev/null > "$work/records"
  # Older archives have no setup table. Verify every profile when it exists.
  if [[ "$("${psql[@]}" -c "SELECT to_regclass('public.desk_setup') IS NOT NULL" </dev/null)" == t ]]; then
    "${psql[@]}" -c "SELECT 'setup:' || business,encode(payload,'hex'),'' FROM desk_setup" \
      </dev/null >> "$work/records"
  fi
  if [[ "$("${psql[@]}" -c "SELECT to_regclass('public.billing_records') IS NOT NULL" </dev/null)" == t ]]; then
    "${psql[@]}" -c "SELECT 'bill:' || profile || ':' || id,encode(payload,'hex'),kind FROM billing_records
      UNION ALL SELECT 'billing-keys:' || id,encode(credentials,'hex'),'' FROM billing_profiles WHERE credentials IS NOT NULL" \
      </dev/null >> "$work/records"
  fi
  cp scripts/verify-recovery.mjs "$work/verify.mjs"
  tar -C "$work" -cf - verify.mjs records keys.tar | docker run --rm -i --network none \
    --read-only --log-driver none --tmpfs /check:rw,size=64m --entrypoint sh "$key_image" \
    -ec 'cd /check && tar xf - && tar xf keys.tar && node verify.mjs'
  phase='cleanup'
  docker rm -fv "$sandbox" >/dev/null
  sandbox=''
  echo "Restored migrations | businesses | owners | enquiries: $restored"
  echo "Encrypted backup: $archive"
  echo 'Recovery check passed. Original database and connections unchanged.'
)
