{$mode objfpc}{$H+}
program shop;
uses cthreads, classes, sysutils, sockets, baseunix;
const name = 'ONE'; price = 5;
var n, total: integer; token: string; lock: TRTLCriticalSection;
function sale: string; var f: text; x, sold: integer;
begin
  EnterCriticalSection(lock); inc(n); total := total + price; assign(f, 'sales.txt'); if FileExists('sales.txt') then append(f) else rewrite(f); writeln(f, price); close(f);
  sold := 0; reset(f); while not eof(f) do begin readln(f, x); sold := sold + x; end; close(f);
  sale := Format('{"name":"%s","n":%d,"total":%d,"sold":%d,"token":"%s","luck":0}', [name, n, total, sold, token]); LeaveCriticalSection(lock);
end;
function serve(p: pointer): ptrint; var s: longint; held, q, b, r: string; c: array[0..4095] of char; k: longint;
begin
  s := longint(ptrint(p)); held := '';
  repeat
    k := pos(#13#10#13#10, held);
    if k = 0 then begin k := fprecv(s, @c, 4096, 0); if k <= 0 then break; SetString(q, @c[0], k); held := held + q; continue; end;
    q := copy(held, 1, k); delete(held, 1, k + 3); b := sale; if copy(q, 1, 9) = 'GET /slow' then sleep(400);
    r := 'HTTP/1.1 200 OK'#13#10'content-length: ' + inttostr(length(b)) + #13#10#13#10 + b; if fpsend(s, @r[1], length(r), MSG_NOSIGNAL) < 0 then break;
  until false; closesocket(s); serve := 0;
end;
var l, s: longint; a: TInetSockAddr; one: longint = 1; f: file of byte; i: integer; x: byte;
begin
  InitCriticalSection(lock); filemode := 0; assign(f, '/dev/urandom'); reset(f); for i := 1 to 16 do begin read(f, x); token := token + LowerCase(HexStr(x, 2)); end; close(f); filemode := 2;
  l := fpsocket(AF_INET, SOCK_STREAM, 0); fpsetsockopt(l, SOL_SOCKET, SO_REUSEADDR, @one, 4); a.sin_family := AF_INET; a.sin_port := htons(StrToInt(GetEnvironmentVariable('PORT'))); a.sin_addr.s_addr := 0; fpbind(l, @a, sizeof(a)); fplisten(l, 64);
  repeat s := fpaccept(l, nil, nil); if s >= 0 then BeginThread(@serve, pointer(ptrint(s))); until false;
end.
