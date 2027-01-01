#!/bin/sh
# Makes the core: checks every theorem, writes the C code, and builds it for WebAssembly. `sh build.sh` needs Lean and nothing else.
set -eu
cd "$(dirname "$0")"
lake build
mkdir -p out
lake env lean --run Emit.lean out/midair.c
# The compiler and the linker are the ones that come with Lean, so that the same source gives the same bytes on every machine.
lean="$(lean --print-prefix)"
for f in out/midair.c c/rt.c; do
  "$lean/bin/clang" --target=wasm32 -mbulk-memory -DNDEBUG -O2 -nostdinc -isystem "$lean/include/clang" -Ic -I"$lean/include" -ffreestanding -fvisibility=hidden -Wall -Wno-unused -c "$f" -o "out/$(basename "$f" .c).o" &
done
wait
"$lean/bin/ld.lld" -flavor wasm --no-entry --export=midair_room --export=midair_ask --strip-all --gc-sections -z stack-size=1048576 --stack-first -o out/midair.wasm out/midair.o out/rt.o
rm out/*.o
if command -v sha256sum >/dev/null; then sha256sum out/midair.wasm; else shasum -a 256 out/midair.wasm; fi
