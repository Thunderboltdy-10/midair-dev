import std/[asyncdispatch, asynchttpserver, os, strutils, strformat, sysrand]
let name = "ONE"
let price = 5
var n, total = 0
var token = ""
for b in urandom(16): token.add b.toHex
proc sale(q: Request) {.async, gcsafe.} =
  {.cast(gcsafe).}:
    inc n
    total += price
    let f = open("sales.txt", fmAppend)
    f.writeLine price
    f.close()
    var sold = 0
    for l in lines("sales.txt"): sold += parseInt(l)
    let s = &"""{{"name":"{name}","n":{n},"total":{total},"sold":{sold},"token":"{token}","luck":0}}"""
    if q.url.path == "/slow": await sleepAsync(400)
    await q.respond(Http200, s)
waitFor newAsyncHttpServer().serve(Port(parseInt(getEnv("PORT"))), sale)
