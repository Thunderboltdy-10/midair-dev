#!/bin/sh
# Short view of the test run: one line per test, details only for failures.
node --test --test-concurrency=6 --test-reporter=spec "${@:-test/*.test.js}" 2>&1 | grep -vE "^\s+at .*(node:|test_runner)|^$" | sed -n '/failing tests/,$p;/^[✔✖]/p;/^ℹ \(pass\|fail\|dur\)/p' | cut -c1-500 | head -${LINES_MAX:-110}
