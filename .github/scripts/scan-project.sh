#!/usr/bin/env bash
# scan-project.sh <project>: what the job `security` of a project says about the files it was given, in the images and with
# the settings that it was given. Whatever blocks here would make the first push of every new project red. The secret scan
# has a job of its own, and a new project has no lockfile yet.
set -euo pipefail
cd "$1"
image() { sed -n "s/^  $1_IMAGE: //p" .github/workflows/security.yml; }
failed=0
check() { echo "::group::$1"; "${@:2}" || { failed=1; echo "::error::$1"; }; echo '::endgroup::'; }

# Both scanners look at what git knows. What the workflow gets from the job `changes` is printed when no job asks for it.
git init --quiet --initial-branch main
git add --all
settings="$(env -u GITHUB_OUTPUT -u GITHUB_STEP_SUMMARY EVENT_NAME=workflow_dispatch node .github/scripts/ci-changes.mjs |
  sed -n 's/^settings=//p' | jq --compact-output --exit-status .security)"
risky_code() {
  mapfile -t options < <(jq -r '(.rules[] | "--config", .), (.skip[] | "--exclude", .)' <<< "$settings")
  docker run --rm -v "$PWD:/src" -w /src -e SEMGREP_ENABLE_VERSION_CHECK=0 "$(image SEMGREP)" \
    semgrep scan --metrics off --timeout 60 --quiet --json-output semgrep.json "${options[@]}" > /dev/null
  jq -r '.results[] | "\(.extra.severity) \(.path):\(.start.line) \(.check_id)"' semgrep.json
  jq -r '.errors[] | select(.level == "error") | "scan error: \(.message)"' semgrep.json
  jq -e --argjson settings "$settings" '([.results[] | select(.extra.severity as $one | $settings.blocks | index($one))]
    + [.errors[] | select(.level == "error")]) | length == 0' semgrep.json
}
check 'Risky code' risky_code
check 'The workflows' docker run --rm -v "$PWD:/repo:ro" -w /repo "$(image ACTIONLINT)" -color
check 'Risky settings in Dockerfiles' docker run --rm -v "$PWD:/repo:ro" -w /repo "$(image TRIVY)" \
  config --config .github/scanners/trivy.yaml .
exit "$failed"
