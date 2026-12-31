#!/bin/sh
# Builds midair on a Mac. The system's own programs are made for a kind of processor (arm64e) that nobody else may build for. They get an empty library, so
# that they run as always when a program starts one of them.
set -e; cd "$(dirname "$0")"; cargo build --release -p midair-run -p midair-outside "$@"; o=target/release/libmidair_outside.dylib
if [ "$(uname -m)" = arm64 ] && ! lipo -archs $o | grep -q arm64e; then
  echo 'int midair_is_not_here;' | cc -arch arm64e -dynamiclib -x c - -o target/release/empty.dylib -install_name @rpath/libmidair_outside.dylib
  cp $o target/release/one.dylib; lipo -create target/release/one.dylib target/release/empty.dylib -output $o; codesign -f -s - $o; lipo -archs $o
fi
