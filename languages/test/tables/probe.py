"""Calls everything that the table of Python names on real objects, and writes down what really happened, in the same form as Probe.java."""
import builtins, collections, importlib, inspect, itertools, json, queue, sys, threading

class T:
    """Something of the program that can be found again wherever it gets to."""
    def __init__(self, of, i, like=None): self.of = of; self.id = like.id if like else f"{of}.{i}"; self.rank = like.rank if like else 9 - i
    def __repr__(self): return f"<{self.id}>"
    def __hash__(self): return hash(self.id)
    def __eq__(self, o): return isinstance(o, T) and o.id == self.id
    def __lt__(self, o): return self.rank < o.rank

def some(i, size): return [T(f"p{i}", k) for k in range(size)]
def named(i, size): return {T(f"p{i}", k): T(f"p{i}", k + 10) for k in range(size)}
def waiting(c, l):
    q = c(); [q.put(x) for x in l]; return q
MAKERS = {"list": lambda i, k: some(i, k), "tuple": lambda i, k: tuple(some(i, k)), "set": lambda i, k: set(some(i, k)), "dict": lambda i, k: named(i, k), "deque": lambda i, k: collections.deque(some(i, k)), "queue": lambda i, k: waiting(queue.Queue, some(i, k)),
          "iterator": lambda i, k: iter(some(i, k)), "pairs": lambda i, k: [(T(f"p{i}", j), T(f"p{i}", j + 10)) for j in range(k)], "numbers": lambda i, k: [3, 1, 2][:k], "lists": lambda i, k: [some(i, k)]}
def function(i, calls, way):
    odd = [False]
    def f(*a):
        s = calls.setdefault(str(i), set()); [s.update(see(x)[0]) for x in a]; odd[0] = not odd[0]; return T(f"f{i}", 0) if way else odd[0]
    return f
GIFTS = {"#0": lambda i, k, c: 0, "#1": lambda i, k, c: 1, "new": lambda i, k, c: T(f"P{i}", 5), "there": None, "text": lambda i, k, c: "a", **{n: (lambda m: lambda i, k, c: m(i, k))(m) for n, m in MAKERS.items()}, "function": lambda i, k, c: function(i, c, 1), "question": lambda i, k, c: function(i, c, 0)}
def plain(o): return o is None or isinstance(o, (int, float, str, bytes, type, range))

def see(o, all=()):
    """Whose things are in something, whose are inside of it, and how it looks. What can only be gone through once is not touched."""
    names, inner, text = set(), set(), []
    def walk(o, depth):
        if depth > 5: return
        for i, a in enumerate(all):
            if a is o and not plain(o) and not isinstance(o, T): names.add(f"P{i}")
        if isinstance(o, T): names.add(o.of); text.append(o.id); (depth and inner.add(o.of)); return
        if plain(o): text.append(repr(o)); return
        text.append("(")
        if isinstance(o, queue.Queue): o = list(o.queue)
        if isinstance(o, dict): l = [x for p in o.items() for x in p]
        elif isinstance(o, (set, frozenset)): l = sorted(o, key=str)
        else:
            try: l = list(itertools.islice(iter(o), 8))
            except TypeError: l = []; text.append(type(o).__name__)
        for x in l: walk(x, depth + 1)
        text.append(")")
    walk(o, 0); return names, inner, " ".join(text)
def opened(o): return not plain(o) and isinstance(o, (list, dict, set, collections.deque, queue.Queue))
def contents(o): return list(o.queue) if isinstance(o, queue.Queue) else list(o) if opened(o) or isinstance(o, tuple) else []

def once(call, hows, first, size, calls):
    a = [MAKERS[first](0, size)] if first else []
    for h in hows:
        i = len(a)
        if h == "there":
            l = [x for x in (contents(a[0]) if a else []) if isinstance(x, T)]
            if not l: return None
            a.append(T(f"P{i}", 0, l[0])); continue
        a.append(GIFTS[h](i, size, calls))
    before = [see(x) if opened(x) else None for x in a]; r = call(*a); names, inner, text = see(r, a); changed, put, after = set(), {}, {}
    for i, b in enumerate(before):
        if b is None: continue
        now = see(a[i]); after[i] = now[2]
        if now[2] != b[2]: changed.add(str(i)); put[str(i)] = now[0] - b[0]
    views = set()
    for i, b in enumerate(before):
        if b is None or r is None or r is a[i] or plain(r) or isinstance(r, T) or any(r is x for x in (a[i].values() if isinstance(a[i], dict) else contents(a[i]))): continue
        for w in (lambda: r.append(T("v", 1)), lambda: r.clear(), lambda: r.update({T("v", 1): 1}), lambda: r.pop()):
            try: w()
            except Exception: pass
        if see(a[i])[2] != after[i]: views.add(str(i))
    return dict(hows=[*hows, str(size)], gives=names, itself=names if isinstance(r, T) else set(), inner=inner if not any(h in ("pairs", "lists") for h in hows) else set(), text=text, changed=changed, put=put, after=after, views=views)

def slow(f, *a):
    out = []; t = threading.Thread(target=lambda: out.append(tried(f, *a)), daemon=True); t.start(); t.join(0.5); return out[0] if out else None
def tried(f, *a):
    try: return f(*a)
    except Exception: return None

def probe(key, name, call, first, most):
    done = 0
    for n in range(most + 1):
        calls, runs = {}, []
        for hows in itertools.product(GIFTS, repeat=n):
            for size in (2, 3):
                r = (slow if first == "queue" else tried)(once, call, hows, first, size, calls)
                if r: runs.append(r)
        if not runs: continue
        on, keeps, off = set(), set(), 1 if first else 0
        by = {tuple(r["hows"]): r for r in runs}
        for r in runs:
            for at, h in enumerate(r["hows"]):
                for other in {"#0": ["#1"], "new": ["there"], "2": ["3"]}.get(h, []):
                    o = by.get(tuple(r["hows"][:at] + [other] + r["hows"][at + 1:]))
                    if o is None: continue
                    last = at == len(r["hows"]) - 1
                    if last and not first: continue
                    d = "p0" if last else f"P{at + off}"
                    if r["text"] != o["text"]: on.add(d)
                    if not last: keeps.update(f"{i}:{d}" for i in r["after"] if r["after"][i] != o["after"].get(i))
        put = {}
        for r in runs:
            for i, s in r["put"].items(): put.setdefault(i, set()).update(s)
        done += 1; l = lambda s: sorted(s)
        print(json.dumps({"from": key, "key": name, "n": n + off, "runs": len(runs), "gives": l(set().union(*(r["gives"] for r in runs))), "inner": l(set().union(*(r["inner"] for r in runs))), "itself": l(set().union(*(r["itself"] for r in runs))), "asked": [], "views": l(set().union(*(r["views"] for r in runs))),
            "changed": l(set().union(*(r["changed"] for r in runs))), "depends": l(on), "keeps": l(keeps), "put": {i: l(s) for i, s in put.items() if s}, "calls": {i: l(s) for i, s in calls.items()}}))
    if not done: print(json.dumps({"from": key, "key": name, "none": "nothing that can be given"}))

for line in sys.stdin:
    of, name, most = line.rstrip("\n").split("\t"); most = int(most)
    if of: probe(of, name, (lambda m: lambda o, *a: getattr(o, m)(*a) if m != "(next)" else next(iter(o)))(name), of, most); continue
    f = None
    try: m, _, x = name.rpartition("."); f = getattr(importlib.import_module(m) if m else builtins, x)
    except (ImportError, AttributeError):
        try: m, _, x = name.rpartition("."); mm, _, c = m.rpartition("."); f = getattr(getattr(importlib.import_module(mm), c), x)
        except Exception: pass
    if f is None: print(json.dumps({"from": "", "key": name, "none": "not there"})); continue
    probe("", name, f, None, most)
