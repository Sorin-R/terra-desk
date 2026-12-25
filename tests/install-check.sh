#!/usr/bin/env bash
# Run the real decision and cleanup code with a disposable fake Docker CLI.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/install-check.sh
scratch=$(mktemp -d)
trap 'rm -f -- "$scratch/created" "$scratch/removed" "$scratch/log"; rmdir "$scratch"' EXIT
desk_port_in_use() { [[ "$scenario" == occupied ]]; }
dc() { docker compose "$@"; }
docker() {
  case "$1 $2" in
    'compose version') [[ "$scenario" != plugin ]] ;;
    'info --format') [[ "$scenario" != stopped ]] || return 1; echo linux ;;
    'compose config') [[ "$scenario" != tags ]] ;;
    'compose ps') if [[ "$scenario" == found ]]; then echo abc; fi ;;
    'compose port') [[ "$scenario" == resume ]] || return 1; echo 127.0.0.1:14320 ;;
    'volume ls') if [[ "$scenario" == volumes ]]; then echo project_postgres; fi ;;
    'run --rm')
      if [[ "$scenario" == bind ]]; then echo 'port is already allocated' >&2; return 1; fi
      if [[ "$scenario" == resume && "$*" == *' -p '* ]]; then return 1; fi
      if [[ "$scenario" == storage ]]; then echo 5119; else echo 5120; fi ;;
    'network inspect')
      case "$scenario" in
        conflict) echo another ;;
        resume) echo project ;;
        *) return 1 ;;
      esac ;;
    'network create')
      if [[ "$scenario" == exhausted && -s "$scratch/created" ]]; then
        echo 'all predefined address pools have been fully subnetted' >&2; return 1
      fi
      printf '%064d\n' "$RANDOM" | tee -a "$scratch/created" ;;
    'network rm') echo "$3" >> "$scratch/removed" ;;
    *) echo 'Unexpected command' >&2; exit 99 ;;
  esac
}
run_case() {
  local scenario=$1 pattern=$2 mode= fresh_code=0
  mode=${3:-fresh}
  : > "$scratch/created"; : > "$scratch/removed"
  (desk_engine; desk_install_checks project "$mode") > "$scratch/log" 2>&1 || fresh_code=$?
  if [[ "$scenario" == ready || "$scenario" == resume ]]; then
    [[ "$fresh_code" == 0 ]]
  else
    [[ "$fresh_code" == 1 ]]
  fi
  grep -Fq "$pattern" "$scratch/log" || { cat "$scratch/log"; exit 1; }
  cmp "$scratch/created" "$scratch/removed"
  if [[ "$scenario" == ready ]]; then [[ $(wc -l < "$scratch/created") == 2 ]]; fi
  if [[ "$scenario" == exhausted ]]; then [[ $(wc -l < "$scratch/created") == 1 ]]; fi
  echo "PASS $scenario"
}
run_case stopped 'Cannot reach Docker'
run_case plugin 'Compose plugin'
run_case tags 'update Compose'
run_case found 'already exists'
run_case volumes 'already exists'
run_case occupied 'Port 14320 is in use'
run_case bind 'cannot be bound'
run_case storage 'at least 5 GiB'
run_case conflict 'already exists'
run_case exhausted 'pool exhausted'
run_case resume 'already owns port' existing
run_case ready 'Both trial network ranges'
