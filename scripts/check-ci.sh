#!/usr/bin/env bash
# Usage: check-ci.sh [--skip <step>]...  A skipped step is named in the output; a step name this script does not
# have, or any other argument, fails before the first step runs.
set -euo pipefail
export CI=true TZ=UTC LANG=C.UTF-8

self=${BASH_SOURCE[0]}
known_steps() { sed -n 's/^step \([^ ]*\) .*/\1/p' "$self" | tr '\n' ' '; }
skip=" "
while [ $# -gt 0 ]; do
  case "$1" in
    --skip)
      name=${2:-}
      case "$name" in "" | *[!a-z0-9-]*) echo "check-ci: --skip needs a step name: $(known_steps)" >&2; exit 2 ;; esac
      if ! grep -q "^step $name " "$self"; then
        echo "check-ci: no step named '$name' to skip; the steps are: $(known_steps)" >&2
        exit 2
      fi
      skip="$skip$name "
      shift 2
      ;;
    *)
      echo "check-ci: unknown argument '$1' (usage: check-ci.sh [--skip <step>]...)" >&2
      exit 2
      ;;
  esac
done

step() {
  local name=$1
  shift
  case "$skip" in *" $name "*) echo "check-ci: skipped $name (--skip $name)"; return 0 ;; esac
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::group::$name"; fi
  "$@"
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::endgroup::"; fi
}

# mongodb-memory-server's postinstall exits 0 when its download fails, so a failed download passes `npm ci` and
# would surface later as test files that find no binary.
mongod_binary_present() {
  node -e '
    require("mongodb-memory-server").DryMongoBinary.locateBinary({}).then((found) => {
      if (found !== undefined) return;
      console.error("No mongod binary for config.mongodbMemoryServer.version in package.json: the download during npm ci failed. Run npm rebuild mongodb-memory-server.");
      process.exit(1);
    });
  '
}

github_runner_jest_workers=3

step mongod mongod_binary_present
step typecheck npm run typecheck
step build npm run build
step contracts python3 .github/contract-tools/exported/sync_contracts.py check --repo server --root .
step conventions python3 .github/contract-tools/exported/lint_conventions.py --root . --only frontmatter --only structure
step test npm test -- --ci --maxWorkers="$github_runner_jest_workers"
step lint npm run lint
step knip npm run knip
