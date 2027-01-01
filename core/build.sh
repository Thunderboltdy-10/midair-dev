#!/bin/sh
# Makes the core: checks every theorem, writes the C code, and builds it for WebAssembly. `sh build.sh` needs Lean, clang and wasm-ld.
set -eu
cd "$(dirname "$0")"
lake build
mkdir -p out
lake env lean --run Emit.lean out/midair.c
inc="$(lean --print-prefix)/include"
clang --target=wasm32 -DNDEBUG -mbulk-memory -O2 -nostdinc -isystem "$inc/clang" -Ic -I"$inc" -Wall -Wno-unused -fvisibility=hidden -ffreestanding -nostdlib \
  -Wl,--no-entry,--export=midair_room,--export=midair_ask,--strip-all,--gc-sections,-z,stack-size=1048576,--stack-first -o out/midair.wasm out/midair.c c/rt.c
ls -l out
