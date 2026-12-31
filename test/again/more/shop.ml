let name = "ONE" and price = 5
let n = ref 0 and total = ref 0 and lock = Mutex.create ()
let token = let f = open_in_bin "/dev/urandom" in let b = really_input_string f 16 in close_in f; String.concat "" (List.map (fun c -> Printf.sprintf "%02x" (Char.code c)) (List.of_seq (String.to_seq b)))
let sale () =
  Mutex.lock lock; incr n; total := !total + price;
  let f = open_out_gen [Open_append; Open_creat] 0o644 "sales.txt" in Printf.fprintf f "%d\n" price; close_out f;
  let f = open_in "sales.txt" in let sold = ref 0 in (try while true do sold := !sold + int_of_string (input_line f) done with End_of_file -> close_in f);
  let s = Printf.sprintf {|{"name":"%s","n":%d,"total":%d,"sold":%d,"token":"%s","luck":0}|} name !n !total !sold token in Mutex.unlock lock; s
let serve s =
  let i = Unix.in_channel_of_descr s and o = Unix.out_channel_of_descr s in
  try while true do
    let first = input_line i in while String.length (input_line i) > 1 do () done; let b = sale () in
    if String.length first > 9 && String.sub first 0 9 = "GET /slow" then Thread.delay 0.4;
    Printf.fprintf o "HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s%!" (String.length b) b done
  with _ -> (try Unix.close s with _ -> ())
let () =
  Sys.set_signal Sys.sigpipe Sys.Signal_ignore; let l = Unix.socket Unix.PF_INET Unix.SOCK_STREAM 0 in Unix.setsockopt l Unix.SO_REUSEADDR true;
  Unix.bind l (Unix.ADDR_INET (Unix.inet_addr_any, int_of_string (Sys.getenv "PORT"))); Unix.listen l 64; while true do let s, _ = Unix.accept l in ignore (Thread.create serve s) done
