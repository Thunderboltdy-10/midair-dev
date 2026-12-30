<?php
$name = 'ONE'; $price = 5; $token = bin2hex(random_bytes(16)); $n = 0; $total = 0; $all = []; $later = [];
$server = stream_socket_server('tcp://0.0.0.0:' . getenv('PORT'));
while (true) {
  $r = [$server, ...$all]; $w = $e = null; stream_select($r, $w, $e, 0, $later ? 20000 : 1000000);
  foreach ($later as $k => [$at, $c, $b]) if (microtime(true) >= $at) { fwrite($c, $b); unset($later[$k]); }
  foreach ($r as $c) {
    if ($c === $server) { $x = stream_socket_accept($server); $all[(int)$x] = $x; continue; }
    $q = fread($c, 8192); if ($q === '' || $q === false) { unset($all[(int)$c]); fclose($c); continue; }
    $n++; $total += $price; file_put_contents('sales.txt', "$price\n", FILE_APPEND); $sold = array_sum(file('sales.txt'));
    $b = json_encode(['name' => $name, 'n' => $n, 'total' => $total, 'sold' => $sold, 'token' => $token, 'luck' => mt_rand() / mt_getrandmax()]); $b = "HTTP/1.1 200 OK\r\ncontent-length: " . strlen($b) . "\r\n\r\n$b";
    if (str_starts_with($q, 'GET /slow')) $later[] = [microtime(true) + .4, $c, $b]; else fwrite($c, $b);
  }
}
