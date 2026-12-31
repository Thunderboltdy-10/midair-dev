#!/bin/sh
# Builds midair on a Mac. The system's own programs there are made for a kind of processor (arm64e) that nobody else can build whole programs for, and a
# library that is not made for it keeps them from starting. So what is let into every program is a door of that kind: behind it is midair's library for
# whoever can use it, and nothing for the others, which run as always.
set -e; cd "$(dirname "$0")"; cargo build --release -p midair-run -p midair-outside "$@"; cd target/release
if [ "$(uname -m)" = arm64 ]; then
  # The door has to name the library, but may not need it, and the linker only takes a name from something of its own kind.
  rm -rf door; mkdir door; echo 'int midair_name;' | cc -arch arm64e -dynamiclib -x c - -o door/name.dylib -install_name @loader_path/libmidair_outside.dylib
  echo 'int midair_door;' | cc -arch arm64e -dynamiclib -x c - -x none -Wl,-weak_library,door/name.dylib -o libmidair_door.dylib -install_name @rpath/libmidair_door.dylib
  rm -rf door; codesign -f -s - libmidair_door.dylib; otool -L libmidair_door.dylib | grep -q libmidair_outside || { echo "the door leads nowhere"; exit 1; }
fi
