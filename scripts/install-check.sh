#!/usr/bin/env bash
# Sourced by both trial entry points. Only remove resources created by this check.
desk_fail() { printf 'Terra Desk: %s\n' "$1" >&2; exit 1; }
desk_engine() {
  command -v docker >/dev/null || desk_fail 'Install Docker Engine or Docker Desktop with the Compose plugin.'
  docker compose version >/dev/null 2>&1 || desk_fail 'Install or update the Docker Compose plugin, then retry.'
  local engine
  engine=$(docker info --format '{{.OSType}}' 2>/dev/null) ||
    desk_fail 'Cannot reach Docker. Start Docker Desktop or check Engine permissions and your Docker context.'
  [[ "$engine" == linux ]] || desk_fail 'Switch Docker to Linux containers before installing.'
  for file in compose.yaml compose.trial.yaml scripts/trial.env; do
    [[ -r "$file" ]] || desk_fail "Missing $file. Use a complete Terra Desk checkout."
  done
  dc config --quiet </dev/null || desk_fail 'Check the trial files and update Compose for !override and !reset support.'
  echo 'OK  Docker and Compose trial configuration'
}
desk_port_in_use() { (exec 3<>/dev/tcp/127.0.0.1/14320) 2>/dev/null; }
desk_install_checks() (
  set -euo pipefail
  local project=$1 mode=$2 image free current volumes port output network id label
  local -a probes=() ports=()
  cleanup_checks() {
    local item
    for item in "${probes[@]}"; do
      docker network rm "$item" >/dev/null 2>&1 || echo "Check temporary Docker network $item before retrying." >&2
    done
  }
  trap cleanup_checks EXIT
  trap 'exit 1' INT TERM HUP
  current=$(dc ps -aq </dev/null) || desk_fail 'Cannot inspect the Compose project. Check the Docker context.'
  volumes=$(docker volume ls -q --filter "name=^${project}_") || desk_fail 'Cannot inspect trial volumes.'
  if [[ "$mode" == fresh && ( -n "$current" || -n "$volumes" ) ]]; then
    desk_fail "Project $project already exists. Keep its volumes and follow docs/UPGRADE.md or the restart instructions."
  fi
  port=$(dc port api 3000 </dev/null 2>/dev/null) || port=''
  if [[ "$mode" == existing && "$port" == 127.0.0.1:14320 ]]; then
    echo 'OK  This trial already owns port 14320'
  else
    if desk_port_in_use; then
      desk_fail 'Port 14320 is in use. Check other trials or SSH tunnels and free the port before retrying.'
    fi
    ports=(-p 127.0.0.1:14320:14320)
  fi
  # The same digest is used by the trial. No bind mounts, application volumes or keys.
  image=$(awk '/^  keys:/{key=1; next} key && /image:/{print $2; exit}' compose.yaml)
  [[ "$image" =~ ^node:[a-zA-Z0-9.-]+@sha256:[a-f0-9]{64}$ ]] || desk_fail 'No pinned Node image found. Check compose.yaml.'
  if ! free=$(docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges:true \
    --network bridge "${ports[@]}" --entrypoint node "$image" -e \
    'const s=require("node:fs").statfsSync("/");console.log(Math.floor(s.bavail*s.bsize/1048576))' 2>&1 </dev/null); then
    case "$free" in
      *'address already in use'*|*'port is already allocated'*|*'ports are not available'*|*'Ports are not available'*|*'port is already in use'*)
        desk_fail 'Port 14320 cannot be bound. Check existing Docker projects, local apps and SSH tunnels.' ;;
      *'no space left'*|*'disk quota'*) desk_fail 'Docker storage is full. Expand the disk and keep your existing volumes.' ;;
      *) desk_fail 'Cannot run the pinned Docker check image. Check registry access, Docker bridge networking and available storage.' ;;
    esac
  fi
  free=${free##*$'\n'}
  free=${free%$'\r'}
  [[ "$free" =~ ^[0-9]+$ ]] || desk_fail 'Docker did not report usable disk capacity.'
  (( free >= 5120 )) || desk_fail "Only $free MiB free for Docker. Allow at least 5 GiB. Expand storage without deleting project volumes."
  echo "OK  Dashboard port and Docker storage ($free MiB free)"
  # Reserve both ranges at once so a pool with only one subnet left also fails.
  for network in private loopback; do
    if label=$(docker network inspect "${project}_$network" --format '{{index .Labels "com.docker.compose.project"}}' 2>/dev/null); then
      [[ "$mode" == existing && "$label" == "$project" ]] ||
        desk_fail "Network ${project}_$network already exists. Verify ownership and use the original project."
      continue
    fi
    if ! output=$(docker network create --internal "desk-check-$$-$RANDOM-$network" 2>&1); then
      case "$output" in
        *subnet*|*'address pool'*|*'address space'*|*overlap*)
          desk_fail 'Docker network pool exhausted or overlapping. Ask the Docker administrator for two unused subnets. Keep other networks and volumes.' ;;
        *) desk_fail 'Docker could not create a temporary network. Check Engine networking and permissions.' ;;
      esac
    fi
    id=${output%$'\r'}
    [[ "$id" =~ ^[a-f0-9]{64}$ ]] || desk_fail 'Docker returned an unexpected network ID.'
    probes+=("$id")
  done
  echo 'OK  Both trial network ranges are available'
)
