"""Applies updates to a running Python program, threads and asyncio included."""
import asyncio
import ast
import collections
import collections.abc
import decimal
import fractions
import hashlib
import importlib
import json
import math
import os
import pathlib
import sys
import threading
import time
import types


class UpdateFailed(Exception):
    pass


_lock = threading.RLock()
_state = {"version": None, "undo": None, "history": []}
_conv = {}      # class -> [conversion]
_kept = {}      # replaced objects stay alive until the switch is over
MISSING = object()


def version():
    return _state["version"]


def live(v):
    """Declare which version this program started as."""
    _state["version"] = v


# ---- data ------------------------------------------------------------------------------

class Conversion:
    __slots__ = ("key", "added", "removed", "up", "busy")

    def __init__(self, key, added, removed, up):
        self.key, self.added, self.removed, self.up, self.busy = key, added, removed, up, threading.local()

    def old(self, o):
        d = o.__dict__
        return any(f in d for f in self.removed) if self.removed else any(f not in d for f in self.added)

    def run(self, o):
        if getattr(self.busy, "on", False):
            return
        self.busy.on = True
        try:
            new = self.up(o)
        finally:
            self.busy.on = False
        d = o.__dict__
        # Another thread may have converted it meanwhile; its values win.
        for k, v in new.items():
            d.setdefault(k, v)
        for f in self.removed:
            d.pop(f, None)


def _hook(cls, conv):
    """Python only calls __getattr__ when an attribute is missing, so up-to-date objects pay nothing."""
    if cls not in _conv:
        _conv[cls] = []
        prev = cls.__dict__.get("__getattr__")
        inherited = getattr(cls, "__getattr__", None)

        def __getattr__(self, name):
            if "__dict__" in dir(type(self)) or hasattr(type(self), "__dict__"):
                for c in _conv[cls]:
                    if name in c.added and c.old(self):
                        c.run(self)
                        if name in self.__dict__:
                            return self.__dict__[name]
            if inherited is not None:
                return inherited(self, name)
            raise AttributeError(f"{type(self).__name__!r} object has no attribute {name!r}")

        cls.__getattr__ = __getattr__
        _kept[cls] = prev
    _conv[cls].append(conv)


def upgrade(o):
    for c in type(o).__mro__:
        for v in _conv.get(c, ()):
            if v.old(o):
                v.run(o)
    return o


def _vars(o=MISSING):
    if o is MISSING:
        return sys._getframe(1).f_locals
    return vars(upgrade(o)) if hasattr(o, "__dict__") else vars(o)


# ---- what is running right now -------------------------------------------------------------

def _running(codes, route=None):
    """Is any of this code part-way through, in any thread, task or generator?

    A call that an earlier step has held back and let go counts as well: it may be about to start.
    Calls that `route` itself is holding do not."""
    here = []
    for t in _tasks():  # first, because a task that runs right now shows only half of itself here
        c = t.get_coro()
        while c is not None:
            f = getattr(c, "cr_frame", None) or getattr(c, "gi_frame", None) or getattr(c, "ag_frame", None)
            code = getattr(c, "cr_code", None) or getattr(c, "gi_code", None) or getattr(c, "ag_code", None)
            if code in codes or _passing(f, code, codes, route):
                return True
            if getattr(c, "cr_running", False):
                here.append(f)
            c = getattr(c, "cr_await", None) or getattr(c, "gi_yieldfrom", None) or getattr(c, "ag_await", None)
    seen = set()
    for f in sys._current_frames().values():
        while f is not None:
            if f.f_code in codes or _passing(f, f.f_code, codes, route):
                return True
            seen.add(id(f))
            f = f.f_back
    return any(id(f) not in seen for f in here)  # it stopped while we looked: look again


def _passing(f, code, codes, route):
    """Is this frame inside the router of another step, on its way to one of these functions?"""
    if f is None or code is not _Route.__call__.__code__ and code is not _Route._later.__code__:
        return False
    r, key = f.f_locals.get("self"), f.f_locals.get("key")
    return r is not None and r is not route and key in r.pairs and any(getattr(x, "__code__", None) in codes for x in r.pairs[key])


def _tasks():
    m = asyncio.tasks
    for _ in range(100):
        try:
            if hasattr(m, "_all_tasks"):  # up to 3.11
                found = list(m._all_tasks)
            elif sys.version_info < (3, 14):
                found = list(m._scheduled_tasks) + list(m._eager_tasks)
            else:  # kept out of reach by Python itself: look through all objects
                import gc
                found = [o for o in gc.get_objects() if isinstance(o, asyncio.Future) and hasattr(o, "get_coro")]
            return [t for t in found if not t.done()]
        except RuntimeError:  # the list changed while we read it
            time.sleep(0)
    raise UpdateFailed("could not list the running asyncio tasks")


# ---- the update ----------------------------------------------------------------------------

def _codes(code):
    yield code
    for c in code.co_consts:
        if isinstance(c, types.CodeType):
            yield from _codes(c)


def _raw(x):
    if isinstance(x, (staticmethod, classmethod)):
        return x.__func__
    return x


def _compile(update):
    """Run each new file's definitions in a scratch copy of the live module's names."""
    out = {}
    for name, src in update["files"].items():
        tree = ast.parse(src, f"<midair {update['to']}>/{name}.py")
        mod = sys.modules.get(name)
        if mod is None and "__main__" in sys.modules and update.get("main") == name:
            mod = sys.modules["__main__"]
        if mod is None:
            if name in update["new"]:
                mod = types.ModuleType(name)
                mod.__dict__["__midair_new__"] = True
            else:
                mod = importlib.import_module(name)
        out[name] = (mod, tree)
    return out


def _function(src_fn, target_globals):
    f = types.FunctionType(src_fn.__code__, target_globals, src_fn.__name__, src_fn.__defaults__, src_fn.__closure__)
    f.__kwdefaults__, f.__annotations__, f.__doc__, f.__qualname__ = src_fn.__kwdefaults__, src_fn.__annotations__, src_fn.__doc__, src_fn.__qualname__
    f.__module__ = src_fn.__module__
    f.__dict__.update(src_fn.__dict__)
    return f


def apply(update, patience=30.0):
    """Apply an update (a dict, or a path to one). Returns what happened, step by step."""
    if not isinstance(update, dict):
        update = json.loads(pathlib.Path(update).read_text(encoding="utf8"))
    with _lock:
        if _state["version"] is not None and update["from"] != _state["version"]:
            raise UpdateFailed(f"update is for {update['from']}, this program is {_state['version']}")
        undo = []
        try:
            report = _apply(update, undo, patience)
        except BaseException:
            for f in reversed(undo):
                f()
            raise
        _state["version"] = update["to"]
        _state["undo"] = (update["from"], undo) if update["reversible"] else None
        _state["history"].append(report)
        return report


def rollback():
    with _lock:
        if not _state["undo"]:
            raise UpdateFailed("the last update cannot be undone (it changed data)")
        was, undo = _state["undo"]
        for f in reversed(undo):
            f()
        _state["version"], _state["undo"] = was, None


def _apply(update, undo, patience):
    units, mods = update["units"], _compile(update)
    decisions = {}
    if update.get("decisions"):
        exec(compile(update["decisions"], "<midair decisions>", "exec"), decisions)

    # Phase 1: build every new object off to the side. Nothing live changes yet.
    scratch = {}
    for name, (mod, tree) in mods.items():
        ns = scratch[name] = dict(mod.__dict__)
        ns["vars"] = _vars
    for name in update["new"]:
        mod, tree = mods[name]
        sys.modules[name] = mod
        undo.append(lambda name=name: sys.modules.pop(name, None))
        exec(compile(tree, f"<midair {update['to']}>/{name}.py", "exec"), mod.__dict__)
    for name, (mod, tree) in mods.items():
        if name in update["new"]:
            continue
        ns = scratch[name]
        for s in tree.body:
            if isinstance(s, (ast.Import, ast.ImportFrom)):
                exec(compile(ast.Module([s], []), "<midair imports>", "exec"), ns)
            elif isinstance(s, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                exec(compile(ast.Module([s], []), f"<midair {update['to']}>/{name}.py", "exec"), ns)

    def module(name):
        return mods[name][0] if name in mods else sys.modules.get(name) or sys.modules["__main__"]

    report = []
    for step in update["steps"]:
        if step["op"] == "retire":
            continue
        t0 = time.perf_counter()
        sets, conv, late, codes, gates = [], [], [], set(), []   # sets: (object, name, value, value before); gates: (old function, new one)

        def put(obj, name, value, had=MISSING):
            sets.append((obj, name, value, getattr(obj, "__dict__", {}).get(name, MISSING) if had is MISSING else had))

        for u in step["units"]:
            info = units[u]
            mod, tree = mods[info["module"]]
            ns = scratch[info["module"]]
            if info["module"] in update["new"]:
                continue
            g = mod.__dict__
            if info["kind"] == "function":
                new = ns[info["name"]]
                _swap(put, gates, codes, g.get(info["name"]), new, mod, info["name"], g, info)
            elif info["kind"] == "method":
                cls_new = ns[info["cls"]]
                cls = g.get(info["cls"])
                if cls is None:
                    continue
                _swap(put, gates, codes, cls.__dict__.get(info["name"]), cls_new.__dict__[info["name"]], cls, info["name"], g, info)
            elif info["kind"] == "class":
                if info["name"] not in g:
                    cls = ns[info["name"]]
                    for k, v in list(cls.__dict__.items()):
                        r = _raw(v)
                        if isinstance(r, types.FunctionType):
                            nf = _function(r, g)
                            if r.__closure__:  # super() needs to see the finished class; keep its cell
                                nf = types.FunctionType(r.__code__, g, r.__name__, r.__defaults__, r.__closure__)
                                nf.__kwdefaults__ = r.__kwdefaults__
                            setattr(cls, k, type(v)(nf) if v is not r else nf)
                    put(mod, info["name"], cls)
            elif info["kind"] in ("state", "value"):
                fn = getattr(decisions.get("state", {}), "get", lambda *_: None)(u)
                src = next(s for s in tree.body if isinstance(s, (ast.Assign, ast.AnnAssign)) and any(isinstance(n, ast.Name) and n.id == info["name"] for t in (s.targets if isinstance(s, ast.Assign) else [s.target]) for n in ast.walk(t)))
                old = update.get("carry", {}).get(u)
                if old:
                    up = fn.get("up") or (lambda x: x)
                    late.append((mod, info["name"], lambda up=up, o=module(old["module"]), n=old["name"]: up(getattr(o, n))))
                elif callable(fn):
                    late.append((mod, info["name"], lambda fn=fn, mod=mod, n=info["name"]: fn(getattr(mod, n))))
                else:
                    late.append((mod, info["name"], lambda s=src, mod=mod, n=info["name"]: _value(s, mod, n)))
            elif info["kind"] == "effect":
                src = next(s for s in tree.body if _digest(s) == info["hash"])
                late.append((None, None, lambda s=src, g=g: exec(compile(ast.Module([s], []), "<midair>", "exec"), g)))
        for info in step.get("gone", ()):  # removed, but possibly still running
            holder = module(info["module"])
            holder = getattr(holder, info["cls"], None) if info.get("cls") else holder
            f = _raw(getattr(holder, "__dict__", {}).get(info["name"]))
            for x in (f.fget, f.fset, f.fdel) if isinstance(f, property) else (f,):
                if isinstance(x, types.FunctionType):
                    codes.update(_codes(x.__code__))
        # imports the new code needs, in the live module
        for u in step["units"]:
            mod, tree = mods[units[u]["module"]]
            if units[u]["module"] in update["new"]:
                continue
            for s in tree.body:
                if isinstance(s, (ast.Import, ast.ImportFrom)):
                    for a in s.names:
                        n = a.asname or a.name.split(".")[0]
                        if n not in mod.__dict__ and n in scratch[units[u]["module"]]:
                            put(mod, n, scratch[units[u]["module"]][n])
            if "vars" not in mod.__dict__ and any("vars" in c.co_names for x in sets for f in [x[2] if x[1] == "__code__" else getattr(_raw(x[2]), "__code__", None)] if isinstance(f, types.CodeType) for c in _codes(f)):
                put(mod, "vars", _vars)  # whole-object reads must see converted objects
        for key in step["shapes"]:
            d = update["shapes"][key]
            if d["trivial"]:
                continue
            m, n = key.split("#")
            conv.append((getattr(mods[m][0], n), _conversion(key, d, decisions, mods[m][0].__dict__)))

        data = []
        for m in update.get("meaning", ()) if step.get("meaning") else ():
            data.append((_scale(m, decisions), [(module(a), b) for a, b in m["self"]], [(module(a), b, n) for a, b, n in m["roots"]], m["graph"]))

        waited, ms = _switch(step, sets, gates, conv, late, codes, undo, patience, data)
        report.append({"id": step["id"], "wait": step["wait"], "units": step["units"], "waitedMs": round(waited * 1000, 2), "switchMs": round(ms * 1000, 4), "prepMs": round((time.perf_counter() - t0 - waited - ms) * 1000, 2)})
    return {"from": update["from"], "to": update["to"], "steps": report}


def _digest(s):
    from .analyze import digest, dump
    return digest(dump(s))


def _value(src, mod, name):
    ns = {}
    exec(compile(ast.Module([src], []), "<midair>", "exec"), mod.__dict__, ns)
    return ns[name]


def _conversion(key, d, decisions, g):
    given = decisions.get("shapes", {}).get(key, {}).get("up")
    autos = {f: compile(d["defaults"][f], "<midair default>", "eval") for f in d["auto"]}

    def up(o):
        new = {f: eval(c, g) for f, c in autos.items()}
        if given:
            new.update(given(o))
        return new

    return Conversion(key, frozenset(d["added"]), tuple(d["removed"]), up)


def _scale(m, decisions):
    """What a stored value becomes when its meaning changed: euros turned into cents, and so on."""
    given = decisions.get("meaning", {}).get(m["id"])
    if m.get("given"):
        return given
    if m.get("map"):
        pairs = [(a, b) for a, b in m["map"]]
        return lambda v: next((b for a, b in pairs if a == v and type(a) is type(v)), v)
    k, c = fractions.Fraction(m["k"]).limit_denominator(10 ** 6), fractions.Fraction(m["c"]).limit_denominator(10 ** 6)

    def up(v):
        if isinstance(v, bool) or not isinstance(v, (int, float, decimal.Decimal, fractions.Fraction)) or v != v or v in (math.inf, -math.inf):
            return v
        if isinstance(v, decimal.Decimal):
            return v * k.numerator / k.denominator + decimal.Decimal(c.numerator) / c.denominator
        if isinstance(v, float):
            r = v * k.numerator / k.denominator + float(c)
            return round(r) if m.get("round") else r
        r = v * k + c
        return round(r) if m.get("round") else r if isinstance(v, fractions.Fraction) else r.numerator if r.denominator == 1 else float(r)

    return up


def _walk(roots, graph, up, undo):
    """Goes through everything that leads to a kind of value, and changes each one there once, however many ways lead to it.
    `graph`: place -> [name, next place, is it there]. Gives back what each root has become: a tuple cannot change, so it is made again."""
    held, seen, done, made, todo = [], set(), set(), {}, []

    def edges(n):
        return graph.get(str(n), ())

    def turned(v, to, hit):
        if isinstance(v, (tuple, frozenset)):
            key = (id(v), to)
            if key not in made:
                held.append(v)
                if isinstance(v, frozenset):
                    new = frozenset(turned(x, e[1], len(e) > 2) for x in v for e in edges(to) if e[0] in ("[]", "*")) if edges(to) else v
                else:
                    l = list(v)
                    for name, nxt, *hits in edges(to):
                        for i in range(len(l)) if name in ("[]", "*") else [int(name)] if name.isdigit() and int(name) < len(l) else [v._fields.index(name)] if name in getattr(v, "_fields", ()) else []:
                            if (id(v), i) not in done or not hits:
                                done.add((id(v), i)) if hits else None
                                l[i] = turned(l[i], nxt, bool(hits))
                    same = all(a is b for a, b in zip(l, v))
                    new = v if same else type(v)(*l) if hasattr(v, "_fields") else type(v)(l)
                made[key] = new
            return made[key]
        if v is None or isinstance(v, (int, float, str, bytes, bool, decimal.Decimal, fractions.Fraction)):
            return up(v) if hit else v
        todo.append((v, to))
        return v

    out = [turned(v, n, False) for v, n in roots]
    while todo:
        x, n = todo.pop()
        if (id(x), n) in seen:
            continue
        seen.add((id(x), n))
        held.append(x)
        for name, to, *hits in edges(n):
            if isinstance(x, set):
                if name in ("[]", "*") and (id(x), "[]") not in done:
                    done.add((id(x), "[]"))
                    was = list(x)
                    new = [turned(v, to, bool(hits)) for v in was]
                    x.clear()
                    x.update(new)
                    undo.append(lambda x=x, was=was: (x.clear(), x.update(was)))
                continue
            if isinstance(x, collections.abc.MutableMapping):
                keys = list(x) if name in ("*", "[]") else [name] if name in x else [int(name)] if name.lstrip("-").isdigit() and int(name) in x else []
                put, get = type(x).__setitem__, type(x).__getitem__
            elif name == "[]" or name.isdigit() and isinstance(x, collections.abc.MutableSequence):
                keys = range(len(x)) if hasattr(x, "__setitem__") and hasattr(x, "__len__") else []
                keys = keys if name == "[]" else [int(name)] if int(name) < len(x) else []
                put, get = type(x).__setitem__ if keys else None, type(x).__getitem__ if keys else None
            else:
                own = getattr(x, "__dict__", None) or {}
                keys = list(own) if name == "*" else [name] if name in own or any(name in getattr(c, "__slots__", ()) for c in type(x).__mro__) and hasattr(x, name) else []
                put, get = object.__setattr__, getattr
            for k in keys:
                if hits and (id(x), k) in done:
                    continue
                v = get(x, k)
                new = turned(v, to, bool(hits))
                if hits:
                    done.add((id(x), k))
                if new is not v:
                    put(x, k, new)
                    undo.append(lambda x=x, k=k, v=v, put=put: put(x, k, v))
    return out


def _swap(put, gates, codes, old, new, owner, name, g, info):
    a, b = _raw(old), _raw(new)
    if isinstance(old, property) and isinstance(new, property):
        for part in ("fget", "fset", "fdel"):
            x, y = getattr(old, part), getattr(new, part)
            if x is not None and y is not None and x.__code__ is not y.__code__:
                _swap(put, gates, codes, x, y, None, None, g, info)
            elif (x is None) != (y is None):
                return put(owner, name, new)
        return
    if isinstance(a, types.FunctionType) and isinstance(b, types.FunctionType) and type(old) is type(new) and not info.get("decorated"):
        if len(a.__code__.co_freevars) == len(b.__code__.co_freevars) and (not b.__closure__ or b.__code__.co_freevars == ("__class__",)):
            codes.update(_codes(a.__code__))
            put(a, "__code__", b.__code__, a.__code__)
            put(a, "__defaults__", b.__defaults__, a.__defaults__)
            put(a, "__kwdefaults__", b.__kwdefaults__, a.__kwdefaults__)
            return
    if isinstance(a, types.FunctionType):
        codes.update(_codes(a.__code__))
    if owner is None:
        raise UpdateFailed(f"{info['name']}: cannot replace this property live")
    nb = b if not isinstance(b, types.FunctionType) else types.FunctionType(b.__code__, g, b.__name__, b.__defaults__, b.__closure__)
    if isinstance(b, types.FunctionType):
        nb.__kwdefaults__, nb.__doc__, nb.__qualname__ = b.__kwdefaults__, b.__doc__, b.__qualname__
        nb.__dict__.update(b.__dict__)
    if isinstance(a, types.FunctionType) and isinstance(nb, types.FunctionType) and type(old) is type(new):
        gates.append((a, nb))
    put(owner, name, type(new)(nb) if new is not b else nb)


class _Route:
    """Stands in for a group of functions while they are being replaced.

    A call made from inside old code gets the old version. Every other call waits until the switch is
    complete, and gets the new one. Putting this in place is one instant; from then on no old code can
    begin, so whatever is found out about running code stays true, however long this thread is paused."""

    def __init__(self, sets, gates, old_codes):
        self.old_codes, self.owner, self.since, self.new = old_codes, threading.get_ident(), None, None
        self.open = threading.Event()
        self.new_codes, self.pairs, self.install, self.remove = set(), {}, [], []
        for o, n, v, was in sets:
            if n == "__code__":
                new = {x[1]: x[2] for x in sets if x[0] is o}
                self._add(o, _twin(o, v, new.get("__defaults__"), new.get("__kwdefaults__")))
        for o, nb in gates:
            self._add(o, nb)
        _routes[id(self)] = self

    def _add(self, o, new_fn):
        was, key = o.__code__, len(self.pairs)
        self.new_codes.update(_codes(new_fn.__code__))
        self.pairs[key] = (_twin(o, was, o.__defaults__, o.__kwdefaults__), new_fn)
        o.__globals__["__midair_routes__"] = _routes
        self.install.append((o, "__code__", _router_code(id(self), key, o)))
        self.remove.append((o, "__code__", was))

    def __call__(self, key, a, k):
        old_fn, new_fn = self.pairs[key]
        f = sys._getframe(2)
        while f is not None:
            if f.f_code in self.old_codes:
                return old_fn(*a, **k)
            if f.f_code in self.new_codes:
                return new_fn(*a, **k)
            f = f.f_back
        if old_fn.__code__.co_flags & 0x80 and not self.open.is_set():  # async: let the event loop carry on meanwhile
            return self._later(key, a, k)
        while self._held():
            self.open.wait(0.05)
        return self.pairs[key][self.new is not False](*a, **k)

    def _held(self):
        """Until the switch is complete or called off. New starting values may wait for other threads
        that call in here, so while they are being worked out nobody is held for more than a second."""
        return not self.open.is_set() and threading.get_ident() != self.owner and not (self.since and time.perf_counter() - self.since > 1)

    async def _later(self, key, a, k):
        while self._held():
            await asyncio.sleep(0.001)
        return await self.pairs[key][self.new is not False](*a, **k)

    def let(self, new):
        """Let the held calls go on, with the new code or, if the switch was called off, the old."""
        self.new = new
        self.open.set()


_routes = {}
_unfinished = []


def _twin(f, code, defaults, kwdefaults):
    t = types.FunctionType(code, f.__globals__, f.__name__, defaults, f.__closure__)
    t.__kwdefaults__ = kwdefaults
    return t


def _router_code(rid, key, f):
    free = f.__code__.co_freevars
    ns = {}
    body = f"def r(*a, **k):\n  {'; '.join(free) or 'pass'}\n  return __midair_routes__[{rid}]({key}, a, k)\n"
    if free:
        body = f"def o({', '.join(free)}):\n" + "".join("  " + x + "\n" for x in body.splitlines()) + "  return r\n"
    exec(compile(body, "<midair router>", "exec"), ns)
    return (ns["o"](*free) if free else ns["r"]).__code__


def _flip(sets):
    """Every assignment happens in one call into C, so with the GIL held no other thread can
    run between the first and the last."""
    collections.deque(map(setattr, [s[0] for s in sets], [s[1] for s in sets], [s[2] for s in sets]), maxlen=0)


class _Window:
    """A thread that has just been given the GIL keeps it for a full switch interval. So let the
    others run, take the GIL back, stretch the interval, and do not let go until done."""

    def __enter__(self):
        self.old = sys.getswitchinterval()
        time.sleep(0.0005)
        sys.setswitchinterval(max(self.old, 0.25))

    def __exit__(self, *_):
        sys.setswitchinterval(self.old)


_CODE = ("__code__", "__defaults__", "__kwdefaults__")


def _finish(route, sets, patience):
    """Old calls are done: put the real functions in place of the router."""
    t0, pause = time.perf_counter(), 0.001
    while time.perf_counter() - t0 < patience:
        if not _running(route.old_codes, route):
            # Calls already inside the router still need it; it is tiny, so it just stays.
            _flip(_settled(route, sets))
            return True
        time.sleep(pause)
        pause = min(pause * 1.3, 0.05)
    return False


def _settled(route, sets):
    """What the routed functions become: the new code, or for a replaced object its own old code again."""
    new = [s for s in sets if s[1] in _CODE]
    routed = {id(s[0]) for s in new}
    return new + [s for s in route.remove if id(s[0]) not in routed]


def _switch(step, sets, gates, conv, late, codes, undo, patience, data=()):
    while _unfinished:
        r, x = _unfinished[0]
        if not _finish(r, x, patience):
            raise UpdateFailed("work from the version before last is still running in the functions being changed")
        _unfinished.pop(0)
    t0 = time.perf_counter()

    def back(changes):
        for o, n, v, was in reversed(changes):
            undo.append(lambda o=o, n=n, was=was: delattr(o, n) if was is MISSING else setattr(o, n, was))

    def commit(route, busy=False):
        """New names, conversions and starting values first, then the functions, all in one instant."""
        t1 = time.perf_counter()
        fresh = [s for s in sets if s[3] is MISSING and s[1] not in _CODE]
        rest = [s for s in sets if s not in fresh]
        with _Window():
            _flip(fresh)
            back(fresh)
            for cls, c in conv:
                _hook(cls, c)
                undo.append(lambda cls=cls, c=c: _conv[cls].remove(c))
            for up, own, roots, graph in data:  # stored values take on their new meaning
                put = [(mod, n, up(mod.__dict__[n]), mod.__dict__[n]) for mod, n in own if n in mod.__dict__]
                there = [(mod, n, at) for mod, n, at in roots if n in mod.__dict__]
                put += [(mod, n, v, mod.__dict__[n]) for (mod, n, _), v in zip(there, _walk([(mod.__dict__[n], at) for mod, n, at in there], graph, up, undo)) if v is not mod.__dict__[n]]
                for mod, n, v, was in put:
                    setattr(mod, n, v)
                    undo.append(lambda o=mod, n=n, was=was: setattr(o, n, was))
            for mod, n, f in late:
                v = f()
                if mod is not None:
                    was = mod.__dict__.get(n, MISSING)
                    setattr(mod, n, v)
                    undo.append(lambda o=mod, n=n, was=was: delattr(o, n) if was is MISSING else setattr(o, n, was))
            back(rest)
            others = [s for s in rest if s[1] not in _CODE]
            _flip(others if busy else others + (_settled(route, sets) if route else [s for s in rest if s[1] in _CODE]))
        return t1 - t0, time.perf_counter() - t1

    def through(route, busy=False):
        try:
            route.since = time.perf_counter()
            out = commit(route, busy)
        except BaseException:
            _flip(route.remove)
            route.let(False)
            raise
        route.let(True)
        return out

    if not codes or step["wait"] == "none" and not conv and not late and not data:
        return commit(None)

    if step["wait"] != "quiet":
        route = _Route(sets, gates, codes)
        _flip(route.install)
        busy = step["wait"] == "overlap" and _running(codes, route)
        out = through(route, busy)
        if busy and not _finish(route, sets, min(patience, 2)):
            left = (route, sets)
            _unfinished.append(left)
            undo.append(lambda: _unfinished.remove(left) if left in _unfinished else None)
        return out

    # quiet: nothing old may be running at the instant of the switch
    pause, held = 0.0005, 0.25
    while time.perf_counter() - t0 < patience:
        until = time.perf_counter() + 0.3
        while time.perf_counter() < until and _running(codes):
            time.sleep(pause)
            pause = min(pause * 1.3, 0.02)
        # Hold new calls for a moment, so that none can begin and the running ones can finish.
        route = _Route(sets, gates, codes)
        _flip(route.install)
        end = time.perf_counter() + held
        while True:
            if not _running(codes, route):
                return through(route)
            if time.perf_counter() > end:
                break
            time.sleep(0.0005)
        _flip(route.remove)
        route.let(False)
        held = min(held * 2, 0.9)
    raise UpdateFailed(f"step {step['id']} found no quiet moment in {patience}s; old work is still using {', '.join(step['units'][:4])}")


# ---- finding updates -----------------------------------------------------------------------

def _read(base, name):
    if base.startswith(("http://", "https://")):
        import urllib.request
        with urllib.request.urlopen(base.rstrip("/") + "/" + name, timeout=30) as r:
            return r.read()
    return pathlib.Path(base, name).read_bytes()


def verifier(public_key):
    """Checks release signatures. Needs the `cryptography` package."""
    import base64
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.serialization import load_der_public_key
    key = load_der_public_key(base64.b64decode(public_key))

    def ok(r):
        text = json.dumps(["midair-1", r["app"], r["from"], r["to"], r["live"], r["file"], r["hash"], r.get("build"), r.get("buildHash")], separators=(",", ":"), ensure_ascii=False)
        try:
            key.verify(base64.b64decode(r.get("sig", "")), text.encode())
            return True
        except (InvalidSignature, ValueError):
            return False
    return ok


def check(base, app=None, verify=None):
    """Apply every update we are missing. `verify(release)` must return True for signed releases."""
    ix = json.loads(_read(base, "index.json"))
    done = []
    while True:
        r = next((x for x in ix["releases"] if x["from"] == _state["version"]), None)
        if r is None or not r["live"]:
            return done
        if app and r["app"] != app:
            raise UpdateFailed("update is for another app")
        if verify and not verify(r):
            raise UpdateFailed(f"{r['to']} is not signed by this app's author; ignored")
        body = _read(base, r["file"])
        if hashlib.sha256(body).hexdigest() != r["hash"]:
            raise UpdateFailed(f"{r['file']} is damaged; ignored")
        done.append(apply(json.loads(body)))


def watch(base, app=None, every=30.0, verify=None, on_error=None):
    def loop():
        while True:
            try:
                check(base, app, verify)
            except Exception as e:  # a bad update must never take the program down
                (on_error or (lambda e: print(f"midair: {e}", file=sys.stderr)))(e)
            time.sleep(every)
    t = threading.Thread(target=loop, name="midair", daemon=True)
    t.start()
    return t
