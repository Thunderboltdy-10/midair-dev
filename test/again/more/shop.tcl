set name "ONE"; set price 5
set n 0; set total 0; if {[catch { set f [open /dev/urandom rb]; binary scan [read $f 16] H* token; close $f }]} { set token [expr {rand()}][expr {rand()}] }
proc come {s host port} { fconfigure $s -blocking 0 -translation crlf -buffering none; fileevent $s readable [list hear $s] }
proc hear {s} {
  global first; if {[gets $s line] < 0} { if {[eof $s]} { close $s; unset -nocomplain first($s) }; return }
  if {![info exists first($s)]} { set first($s) $line } elseif {$line eq ""} { set q $first($s); unset first($s); set b [sale]; after [expr {[string match "GET /slow*" $q] ? 400 : 0}] [list answer $s $b] }
}
proc sale {} {
  global name price n total token; incr n; incr total $price; set f [open sales.txt a]; puts $f $price; close $f
  set f [open sales.txt]; set sold 0; foreach x [split [string trim [read $f]] \n] { incr sold $x }; close $f
  return "{\"name\":\"$name\",\"n\":$n,\"total\":$total,\"sold\":$sold,\"token\":\"$token\",\"luck\":[expr {rand()}]}"
}
proc answer {s b} { catch { puts -nonewline $s "HTTP/1.1 200 OK\ncontent-length: [string length $b]\n\n$b"; flush $s } }
socket -server come $env(PORT); vwait forever
