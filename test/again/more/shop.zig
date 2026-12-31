const std = @import("std");
const name = "ONE";
const price = 5;
var n: u32 = 0;
var total: u32 = 0;
var token: [32]u8 = undefined;
var lock = std.Thread.Mutex{};
fn sale(b: []u8) ![]u8 {
    lock.lock();
    defer lock.unlock();
    n += 1;
    total += price;
    const f = try std.fs.cwd().createFile("sales.txt", .{ .truncate = false, .read = true });
    defer f.close();
    try f.seekFromEnd(0);
    try f.writer().print("{d}\n", .{price});
    try f.seekTo(0);
    const all = try f.readToEndAlloc(std.heap.page_allocator, 1 << 20);
    defer std.heap.page_allocator.free(all);
    var sold: u32 = 0;
    var l = std.mem.tokenizeScalar(u8, all, '\n');
    while (l.next()) |x| sold += try std.fmt.parseInt(u32, x, 10);
    return std.fmt.bufPrint(b, "{{\"name\":\"{s}\",\"n\":{d},\"total\":{d},\"sold\":{d},\"token\":\"{s}\",\"luck\":0}}", .{ name, n, total, sold, token });
}
fn serve(c: std.net.Server.Connection) void {
    defer c.stream.close();
    var held: [4096]u8 = undefined;
    var h = std.http.Server.init(c, &held);
    while (h.state == .ready) {
        var q = h.receiveHead() catch return;
        var b: [512]u8 = undefined;
        const s = sale(&b) catch return;
        if (std.mem.eql(u8, q.head.target, "/slow")) std.Thread.sleep(400 * std.time.ns_per_ms);
        q.respond(s, .{}) catch return;
    }
}
pub fn main() !void {
    var r: [16]u8 = undefined;
    std.crypto.random.bytes(&r);
    token = std.fmt.bytesToHex(r, .lower);
    var l = try (try std.net.Address.parseIp("0.0.0.0", try std.fmt.parseInt(u16, try std.process.getEnvVarOwned(std.heap.page_allocator, "PORT"), 10))).listen(.{ .reuse_address = true });
    while (true) { const t = try std.Thread.spawn(.{}, serve, .{try l.accept()}); t.detach(); }
}
