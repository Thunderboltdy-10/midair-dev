#!/bin/sh
# batch.sh <at a time> <seconds each> <commits> project...   Replays several projects at once.
cd "$(dirname "$0")"; P=$1; L=$2; N=$3; shift 3; mkdir -p "$OSS/log"
printf '%s\n' "$@" | LIMIT=$L xargs -P "$P" -I{} sh -c 'timeout $(($LIMIT + 200)) node replay.mjs {} '"$N"' > "$OSS/log/{}'"$TAG"'" 2>&1; tail -n 1 "$OSS/log/{}'"$TAG"'" | cut -c1-420'
