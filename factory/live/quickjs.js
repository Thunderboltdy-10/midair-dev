let made = 0;
function value() { return { v: 1000, s: "version 1000 with a long text that is not kept only once" }; }
function make(i) { made++; let own = i; return function (d) { own += d; return [value().v, own, i]; }; }
class Box { constructor(k) { this.k = k; this.n = 0; } add() { this.n++; return [1000, this.n, x => x + this.n + 1000]; } }
const all = [], boxes = [], sum = [];
for (let i = 0; i < 5000; i++) { all[i] = make(i); boxes[i] = new Box(i); sum[i] = 0; }
let last = 0, seen = 0, n = 0; const t = Date.now();
function check(c, m) { if (!c) throw Error(m); }
while (Date.now() - t < 4000) {
  n++; const k = n % 5000; const [v, own, i] = all[k](1); sum[k]++;
  check(i === k && own === k + sum[k], "state lost"); check(v >= last, "went back from " + last + " to " + v);
  if (v !== last) { last = v; seen++; }
  const x = value(); check(x.s === "version " + x.v + " with a long text that is not kept only once", x.s);
  const b = boxes[k], was = b.n; const [bv, bn, f] = b.add(); check(bv >= last && bn === was + 1 && f(1) === 1 + bn + bv, "box");
  if (n % 7 === 0) { all[k] = make(k); sum[k] = 0; }
  const junk = []; for (let j = 0; j < 20; j++) junk.push([j, j + "x" + n]);
}
print("ok " + seen + " versions, " + n + " rounds");
