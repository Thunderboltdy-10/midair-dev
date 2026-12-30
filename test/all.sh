#!/bin/sh
# Every test, in groups that do not disturb each other, with a short summary.
cd "$(dirname "$0")/.." || exit 1
O=$(mktemp -d); t() { eval g=\$#; node --test --test-concurrency=2 --test-reporter=spec "$@" 2>&1; }
t test/meaning.test.js test/units.test.js test/units2.test.js test/units-random1.test.js test/units-random2.test.js test/units-forgotten.test.js test/side.test.js > "$O/meaning" &
t test/code.test.js test/data.test.js test/async.test.js test/releases.test.js test/chain.test.js test/syntax.test.js test/refuse.test.js test/shared.test.js test/restart.test.js test/rename.test.js test/questions.test.js test/agents.test.js test/renew.test.js test/setup.test.js test/imports.test.js test/brief.test.js test/objects.test.js test/types.test.js test/unnamed.test.js > "$O/code" &
t test/react.test.js test/fleet.test.js test/python.test.js test/journey.test.js test/browser.test.js > "$O/hosts" &
t test/python-units.test.js test/python-units2.test.js test/python-data.test.js > "$O/python" &
t test/plain.test.js > "$O/plain" &
t test/rust.test.js test/cpp.test.js test/cpp-hidden.test.js > "$O/rust" &
t test/wire.test.js test/wire-random1.test.js test/wire-random2.test.js test/wire-random3.test.js > "$O/wire" &
t test/services.test.js test/saved-packages.test.js > "$O/services" &
t test/services-random1.test.js test/services-random2.test.js > "$O/services2" &
t test/saved.test.js test/saved-random3.test.js > "$O/saved" &
t test/saved2.test.js test/saved-random1.test.js test/saved-random2.test.js > "$O/saved2" &
wait
# These measure behaviour under load, so they run once the rest is done.
t test/random1.test.js test/random2.test.js test/random3.test.js test/load.test.js test/wire-live.test.js test/patience.test.js > "$O/load"
bad=0
for g in meaning code hosts python plain rust wire services services2 saved saved2 load; do
  echo "$g: $(grep -E '^ℹ (pass|fail|cancelled|skipped) ' "$O/$g" | tr '\n' ' ')"
  grep -E '^# seed' "$O/$g"
  # A test that runs out of time counts as cancelled, not as failed.
  if ! grep -q '^ℹ fail 0' "$O/$g" || ! grep -q '^ℹ cancelled 0' "$O/$g"; then bad=1; sed -n '/failing tests/,$p' "$O/$g" | grep -vE '^\s+at .*node:' | cut -c1-600 | head -${LINES_MAX:-40}; fi
done
rm -r "$O"; exit $bad
