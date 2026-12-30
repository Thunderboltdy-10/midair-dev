#!/bin/sh
# three at a time, so that the computer stays usable
printf '%s\n' "$@" | xargs -P 3 -I{} sh -c 'timeout 170 node lab.mjs {} > l-{}.txt 2>&1'
for t in "$@"; do echo "== $t"; cut -c1-600 l-$t.txt | tail -22; done
