# Sourced by the deployment scripts. The caller defines dc and mode.
[[ -t 0 && -t 1 ]] || { echo 'Use a private interactive VPS terminal.' >&2; exit 1; }
set +x
auth=$(mode)
if [[ "$1" == owner && "$auth" == browser ]]; then echo 'Owner already configured.'; exit 1; fi
if [[ "$1" == reset-owner ]]; then
  read -r -p 'Replace the owner and authenticator and revoke all sessions? Type RESET to proceed: ' confirm
  [[ "$confirm" == RESET ]] || exit 1
fi
read -r -p 'Owner email: ' email
IFS= read -r -s -p 'New password (15 to 256 characters): ' first
printf '\n'
IFS= read -r -s -p 'Repeat password: ' second
printf '\n'
[[ "$first" == "$second" && -n "$first" ]] || { echo 'Passwords did not match or were blank.'; exit 1; }
secret=$(dc exec -T api node --input-type=module -e 'import {Secret} from "otpauth";console.log(new Secret({size:20}).base32)')
echo 'Add Terra Desk as a time-based key in your authenticator. Keep this key private.'
printf '%s\n' "$secret"
read -r -s -p 'Enter the current six-digit code: ' otp
printf '\n'
printf '%s\n' "$email" "$first" "$secret" "$otp" | dc exec -T api node --import tsx apps/api/owner.ts "$1"
unset first second secret otp
dc restart api
dc up -d --no-deps --wait api
