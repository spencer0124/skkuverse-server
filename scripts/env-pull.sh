#!/bin/sh
# `npm run env:pull`, which `npm run dev` and `npm run dev:prod-api` run first: renders .env from the secret store
# with the project and config this checkout was set up with (`doppler setup`), so the repository names neither.
# Arguments go on to scripts/render_env.py: `npm run env:pull -- --force` discards a hand edit of .env.
set -eu
cd "$(dirname "$0")/.."

by_hand="Without access to the secret store, write .env by hand with the names in config/env.dev.keys and start with: npm run dev --ignore-scripts"

if ! command -v doppler >/dev/null 2>&1; then
  echo "env:pull: the doppler CLI is not installed. $by_hand" >&2
  exit 1
fi
project=$(doppler configure get project --plain)
config=$(doppler configure get config --plain)
if [ -z "$project" ] || [ -z "$config" ]; then
  echo "env:pull: no project and config are set up for this checkout; run \`doppler setup\` in it once. $by_hand" >&2
  exit 1
fi
exec python3 scripts/render_env.py --keys config/env.dev.keys --out .env --local -p "$project" -c "$config" "$@"
