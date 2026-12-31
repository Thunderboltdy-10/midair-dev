val name = "ONE" val price = 5
val n = ref 0 val total = ref 0 val lock = Thread.Mutex.mutex ()
val token = let val f = BinIO.openIn "/dev/urandom" val b = BinIO.inputN (f, 16) in BinIO.closeIn f; String.concat (map (fn w => Word8.toString w) (Word8Vector.foldr (op ::) [] b)) end
fun sale () = (Thread.Mutex.lock lock; n := !n + 1; total := !total + price;
  let val f = TextIO.openAppend "sales.txt" val () = TextIO.output (f, Int.toString price ^ "\n") val () = TextIO.closeOut f val f = TextIO.openIn "sales.txt" val all = TextIO.inputAll f val () = TextIO.closeIn f
      val sold = foldl (fn (x, s) => s + valOf (Int.fromString x)) 0 (String.tokens (fn c => c = #"\n") all) val i = Int.toString
      val b = "{\"name\":\"" ^ name ^ "\",\"n\":" ^ i (!n) ^ ",\"total\":" ^ i (!total) ^ ",\"sold\":" ^ i sold ^ ",\"token\":\"" ^ token ^ "\",\"luck\":0}" in Thread.Mutex.unlock lock; b end)
fun serve s = let val q = Byte.bytesToString (Socket.recvVec (s, 4096)) in if q = "" then Socket.close s else
  let val b = sale () val () = if String.isPrefix "GET /slow" q then OS.Process.sleep (Time.fromMilliseconds 400) else () val r = Byte.stringToBytes ("HTTP/1.1 200 OK\r\ncontent-length: " ^ Int.toString (size b) ^ "\r\n\r\n" ^ b) in ignore (Socket.sendVec (s, Word8VectorSlice.full r)); serve s end end handle _ => Socket.close s
fun main () = let val l = INetSock.TCP.socket () val () = Socket.Ctl.setREUSEADDR (l, true) val () = Socket.bind (l, INetSock.any (valOf (Int.fromString (valOf (OS.Process.getEnv "PORT"))))) val () = Socket.listen (l, 64)
  fun loop () = let val (s, _) = Socket.accept l in Thread.Thread.fork (fn () => serve s, []); loop () end in loop () end
val () = main ()
