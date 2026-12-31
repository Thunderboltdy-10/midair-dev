import Foundation
#if canImport(Glibc)
import Glibc
let stream = Int32(SOCK_STREAM.rawValue)
#else
import Darwin
let stream = SOCK_STREAM
#endif
let name = "ONE", price = 5
var n = 0, total = 0
let token = UUID().uuidString, lock = NSLock()
func sale() -> String {
    lock.lock(); defer { lock.unlock() }
    n += 1; total += price
    let f = fopen("sales.txt", "a")!; fputs("\(price)\n", f); fclose(f)
    let sold = try! String(contentsOfFile: "sales.txt", encoding: .utf8).split(separator: "\n").reduce(0) { $0 + Int($1)! }
    return "{\"name\":\"\(name)\",\"n\":\(n),\"total\":\(total),\"sold\":\(sold),\"token\":\"\(token)\",\"luck\":\(Double.random(in: 0..<1))}"
}
func serve(_ s: Int32) {
    var b = [UInt8](repeating: 0, count: 4096)
    while true {
        let k = recv(s, &b, b.count, 0); if k <= 0 { break }
        let q = String(decoding: b[0..<k], as: UTF8.self), a = sale(); if q.hasPrefix("GET /slow") { usleep(400000) }
        let r = Array("HTTP/1.1 200 OK\r\ncontent-length: \(a.utf8.count)\r\n\r\n\(a)".utf8); _ = send(s, r, r.count, 0)
    }
    close(s)
}
signal(SIGPIPE, SIG_IGN)
let l = socket(AF_INET, stream, 0); var one: Int32 = 1; setsockopt(l, SOL_SOCKET, SO_REUSEADDR, &one, 4)
var a = sockaddr_in(); a.sin_family = sa_family_t(AF_INET); a.sin_port = UInt16(ProcessInfo.processInfo.environment["PORT"]!)!.bigEndian
_ = withUnsafePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(l, $0, 16) } }
listen(l, 64)
while true { let s = accept(l, nil, nil); if s >= 0 { Thread.detachNewThread { serve(s) } } }
