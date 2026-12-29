#!/usr/bin/env bash
# Runs the commands of COMMANDS, a JSON list, each in a shell of its own.
#
#   bash run-commands.sh each    needs every one of them: stops at the first that fails (installing)
#   bash run-commands.sh all     runs all of them, whatever the one before it said, and fails when one did: one push
#                                shows everything there is to fix (checks). An empty list fails too: nothing was checked
set -euo pipefail
mode="$1"
# On its own line, so that a missing jq or a broken list ends the job. Inside `< <(jq …)` nobody would see that it
# failed: no command would run, and the job would be green.
list="$(jq -r '.[]' <<< "$COMMANDS")"
if [ -n "${SHORT_WAITS:-}" ]; then
  echo '::notice::SHORT_WAITS is set and ignored: the tests keep their long waits. The short ones are for a test run by hand'
fi
unset SHORT_WAITS
ran=0
failed=0
while IFS= read -r command; do
  command="${command%$'\r'}"
  [ -n "$command" ] || continue
  ran=$((ran + 1))
  echo "::group::$command"
  bash -eo pipefail -c "$command" < /dev/null || { failed=1; echo "::error::failed: $command"; }
  echo '::endgroup::'
  [ "$mode" = all ] || [ "$failed" = 0 ] || exit 1
done <<< "$list"
if [ "$mode" = all ] && [ "$ran" = 0 ]; then
  echo '::error::there was no command to run, so nothing was checked'
  exit 1
fi
exit "$failed"
