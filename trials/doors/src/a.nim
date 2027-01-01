import os
var sold: seq[int]
proc price(n: int): int {.noinline.} = n * 2
proc show(n: int) {.noinline.} = (sold.add price(n); var t = 0; (for x in sold: t += x); echo "v1 ", n, " total ", t; flushFile(stdout))
var n = 1
while true: (show(n); sleep(100); inc n)
