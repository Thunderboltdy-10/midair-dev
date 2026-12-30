# codex.sh <exe> [old new]: one run on the big trial, checked against the reference
cd "$PERF"; free=$(powershell -NoProfile -Command "[int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB)"); [ "$free" -ge 6 ] || { echo "only $free GB free"; exit 1; }
rm -f out/new/update.bin; MIDAIR_TIMES=1 $1 ../old/codex.exe ../new/codex.exe out/new > out/new.txt 2> out/new.times; rm -f out/new/new.bin; python cmp.py out/ref3/update.bin out/new/update.bin | sed -n 2p; cat out/new.times
