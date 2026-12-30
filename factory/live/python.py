import time

made = 0


def value():
    return {"v": 1000, "s": "version 1000 with a long text that is not kept only once"}


def make(i):
    global made
    made += 1
    own = i

    def step(d):
        nonlocal own
        own += d
        return value()["v"], own, i
    return step


class Box:
    def __init__(self, k):
        self.k = k
        self.n = 0

    def add(self):
        self.n += 1
        return 1000, self.n, lambda x: x + self.n + 1000


def counts(k):
    n = 0
    while True:
        n += 1
        yield value()["v"], n


def check(c, m):
    if not c:
        raise Exception(m)


all_ = [make(i) for i in range(5000)]
boxes = [Box(i) for i in range(5000)]
gens = [counts(i) for i in range(500)]
sums = [0] * 5000
turns = [0] * 500
last = seen = n = 0
t = time.time()
while time.time() - t < 4:
    n += 1
    k = n % 5000
    v, own, i = all_[k](1)
    sums[k] += 1
    check(i == k and own == k + sums[k], "state lost")
    check(v >= last, f"went back from {last} to {v}")
    if v != last:
        last = v
        seen += 1
    x = value()
    check(x["s"] == f"version {x['v']} with a long text that is not kept only once", x["s"])
    b = boxes[k]
    was = b.n
    bv, bn, f = b.add()
    check(bv >= last and bn == was + 1 and f(1) >= 1 + bn + bv, "box")
    g = k % 500
    gv, gn = next(gens[g])
    turns[g] += 1
    check(gn == turns[g] and gv >= last, "generator")
    if n % 7 == 0:
        all_[k] = make(k)
        sums[k] = 0
    junk = [(j, f"{j}x{n}") for j in range(20)]
print("ok", seen, "versions,", n, "rounds")
