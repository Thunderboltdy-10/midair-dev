# when.sh <GB> <command>: waits up to 25 minutes for that much free memory, then runs it
n=$1; shift; for i in $(seq 150); do f=$(powershell -NoProfile -Command "[int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB)"); [ "$f" -ge "$n" ] && exec "$@"; sleep 10; done; echo "never $n GB free"; exit 1
