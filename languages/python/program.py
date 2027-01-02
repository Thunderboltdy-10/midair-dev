"""Python, in the form that every language is brought into (core/Midair/Program.lean).

    python program.py FILE...      writes the program as JSON

It reads the source with Python's own parser and runs nothing. What it cannot follow it says with a step `lost`, and then nothing that
could be reached from there is changed while the application runs.
"""
import ast, builtins, json, os, sys

LIB = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "library.json")))
OPS = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.Div: "/", ast.FloorDiv: "//", ast.Mod: "%", ast.Pow: "**", ast.LShift: "<<", ast.RShift: ">>", ast.BitOr: "|", ast.BitXor: "^", ast.BitAnd: "&", ast.MatMult: "@",
       ast.Eq: "==", ast.NotEq: "!=", ast.Lt: "<", ast.LtE: "<=", ast.Gt: ">", ast.GtE: ">=", ast.Is: "is", ast.IsNot: "is not", ast.In: "in", ast.NotIn: "not in", ast.USub: "neg", ast.UAdd: "pos", ast.Invert: "~", ast.Not: "not"}
# What the language calls by itself when something is worked out with an object of the program. With `<` it is called on the second one.
ARITH = {"+": "add", "-": "sub", "*": "mul", "/": "truediv", "//": "floordiv", "%": "mod", "**": "pow", "<<": "lshift", ">>": "rshift", "|": "or", "^": "xor", "&": "and", "@": "matmul"}
SAYS = {**{k: [f"__{v}__", f"<__r{v}__"] for k, v in ARITH.items()}, **{k + "=": [f"__i{v}__"] for k, v in ARITH.items()}, "==": ["__eq__", "<__eq__"], "!=": ["__ne__", "<__ne__", "__eq__", "<__eq__"], "<": ["__lt__", "<__gt__"], ">": ["__gt__", "<__lt__"], "<=": ["__le__", "<__ge__"], ">=": ["__ge__", "<__le__"],
        "str": ["__str__", "__repr__"], "repr": ["__repr__"], "text": ["__str__", "__repr__", "__format__"], "len": ["__len__"], "bool": ["__bool__", "__len__"], "hash": ["__hash__"], "neg": ["__neg__"], "pos": ["__pos__"], "~": ["__invert__"], "int": ["__int__", "__index__"], "float": ["__float__"], "abs": ["__abs__"], "round": ["__round__"], "format": ["__format__", "__str__", "__repr__"]}
# All of them that are followed. A class with another one cannot be.
SPECIAL = {m.lstrip("<") for l in SAYS.values() for m in l} | {"__init__", "__call__", "__getitem__", "__setitem__", "__delitem__", "__contains__", "__enter__", "__exit__", "__aenter__", "__aexit__", "__iter__", "__next__", "__aiter__", "__anext__"}
DECORATED = {"property", "setter", "staticmethod", "classmethod", "abstractmethod", "override"}
MANY = 6  # so many of those that `*a` takes are told apart
FUNCS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)
COMPS = (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)


def bound(node):
    """The names that a function makes its own, and those that it takes from elsewhere."""
    own, out = set(), set()
    def target(t):
        for x in ast.walk(t):
            if isinstance(x, ast.Name) and isinstance(x.ctx, (ast.Store, ast.Del)): own.add(x.id)
    def go(n):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            own.add(n.name); return
        if isinstance(n, ast.Lambda) or isinstance(n, COMPS): 
            for x in ast.walk(n):
                if isinstance(x, ast.NamedExpr): own.add(x.target.id)
            return
        if isinstance(n, (ast.Global, ast.Nonlocal)): out.update(n.names)
        if isinstance(n, ast.Name) and isinstance(n.ctx, (ast.Store, ast.Del)): own.add(n.id)
        if isinstance(n, ast.ExceptHandler) and n.name: own.add(n.name)
        if isinstance(n, (ast.Import, ast.ImportFrom)):
            for a in n.names: own.add((a.asname or a.name).split(".")[0])
        for c in ast.iter_child_nodes(n): go(c)
    body = [node.body] if isinstance(node, ast.Lambda) else node.body
    for s in body: go(s)
    return own - out


def params(a): return [x.arg for x in a.posonlyargs + a.args + a.kwonlyargs]
def everything(a): return params(a) + [x.arg for x in (a.vararg, a.kwarg) if x]
def yields(f):
    """Is it worked out step by step, when somebody asks for the next one?"""
    todo = [f.body] if isinstance(f, ast.Lambda) else list(f.body)
    while todo:
        x = todo.pop()
        if isinstance(x, (ast.Yield, ast.YieldFrom)): return True
        if not isinstance(x, FUNCS + (ast.ClassDef,)): todo.extend(ast.iter_child_nodes(x))
    return False
def last(d): d = d.func if isinstance(d, ast.Call) else d; return d.attr if isinstance(d, ast.Attribute) else d.id if isinstance(d, ast.Name) else None
def strange(n): return n.startswith("__") and n.endswith("__") and n not in SPECIAL
def failing(n): x = getattr(builtins, n or "", None); return isinstance(x, type) and issubclass(x, BaseException)


class Program:
    def __init__(self, files):
        self.fns, self.vars, self.names, self.asks = [], {}, set(), dict(LIB["asks"])
        for n in [*LIB["plain"], *SPECIAL]: self.asks[n] = {**self.asks.get(n, {"looks": 1, "calm": 1}), "plain": 1}
        self.trees = [(name, ast.parse(text)) for name, text in files]
        classes = [c for _, t in self.trees for c in ast.walk(t) if isinstance(c, ast.ClassDef)]
        self.classes = {c.name: c for c in classes}
        methods = [(c, m) for c in classes for m in c.body if isinstance(m, FUNCS)]
        self.methods = {}
        for _, m in methods: self.methods[m.name] = max(self.methods.get(m.name, 0), len(params(m.args)) - 1)
        self.properties = {m.name for _, m in methods if any(last(d) in ("property", "cached_property") for d in m.decorator_list)}
        self.setters = {m.name for _, m in methods if any(isinstance(d, ast.Attribute) and d.attr == "setter" for d in m.decorator_list)}
        self.static = {m.name for _, m in methods if any(last(d) in ("staticmethod", "classmethod") for d in m.decorator_list)}
        defs = [f for _, t in self.trees for f in ast.walk(t) if isinstance(f, FUNCS)]; calls = [c for _, t in self.trees for c in ast.walk(t) if isinstance(c, ast.Call)]
        self.contexts = {f.name for f in defs if not isinstance(f, ast.Lambda) and any(last(d) in ("contextmanager", "asynccontextmanager") for d in f.decorator_list)}
        self.steps = {f.name for f in defs if not isinstance(f, ast.Lambda) and yields(f)}
        self.later = {f.name for f in defs if isinstance(f, ast.AsyncFunctionDef)} - self.steps
        # The names that things are given by, and those that they can be given by to a function of that name.
        self.named = sorted({k.arg for c in calls for k in c.keywords if k.arg}); self.takes = {}
        for f in defs: self.takes.setdefault(getattr(f, "name", "lambda"), set()).update(params(f.args))
        self.every = sorted(set(self.named).union(*self.takes.values())) if self.takes else self.named
        # A class that is not only called and named: what is called on a variable can then be called on the class.
        used = {id(x) for _, t in self.trees for n in ast.walk(t) for x in ([n.func, *(n.args if last(n) in ("isinstance", "issubclass") else [])] if isinstance(n, ast.Call) else [n.value] if isinstance(n, ast.Attribute) else n.bases if isinstance(n, ast.ClassDef) else [n.type] if isinstance(n, ast.ExceptHandler) else [n.annotation] if isinstance(n, (ast.arg, ast.AnnAssign)) else [n.returns] if isinstance(n, FUNCS[:2]) else []) if x}
        self.valued = any(isinstance(n, ast.Name) and n.id in self.classes and isinstance(n.ctx, ast.Load) and id(n) not in used for _, t in self.trees for n in ast.walk(t))
        self.modules = {name for name, _ in self.trees}
        # Where each function is written, and which ones are behind what has no place of its own: a class that is called, and a method that remembers whom it belongs to.
        self.at, self.via = {}, {}
        # What is worked out step by step is only followed where it is used up at once.
        self.eager = {id(a) for c in calls if (c.func.attr in ("join", "extend", "update", "fromkeys") if isinstance(c.func, ast.Attribute) else isinstance(c.func, ast.Name) and c.func.id in ("sum", "any", "all", "list", "tuple", "set", "dict", "sorted", "min", "max", "frozenset", "next")) for a in c.args}
        for _, t in self.trees:
            for x in ast.walk(t):
                if isinstance(x, (ast.For, ast.AsyncFor, ast.comprehension)): self.eager.add(id(x.iter))
                if isinstance(x, ast.YieldFrom): self.eager.add(id(x.value))
                if isinstance(x, (ast.With, ast.AsyncWith)): self.eager |= {id(i.context_expr) for i in x.items if isinstance(i.context_expr, ast.Call) and last(i.context_expr) in self.contexts}
        for name, tree in self.trees: Function(self, None, name, name, tree, tree, start=True).whole()

    def name(self, n):
        k, i = n, 1
        while k in self.names: i += 1; k = f"{n}+{i}"
        self.names.add(k); return k

    def json(self): return {"roles": ["server"], "fns": self.fns, "vars": [{"name": v} for v in self.vars], "asks": self.asks, "classes": LIB["classes"], "places": {"at": self.at, "via": {k: [n for n in self.at if n in v or n.split("+")[0].rsplit(".", 1)[-1] in v] for k, v in self.via.items()}}}


class Function:
    """One function: its own variables are registers, and those that a function inside it uses too are boxes."""
    def __init__(self, prog, outer, module, name, node, body, start=False, cls=None):
        self.p, self.outer, self.module, self.node, self.cls = prog, outer, module, node, cls
        self.code, self.tries, self.start = [], [], start
        self.title = name; self.id = prog.name(name); self.now = node
        if not start and hasattr(node, "lineno"): prog.at[self.id] = [module, node.lineno, node.col_offset]
        self.regs, self.n, self.holds, self.ends, self.alias, self.cleanups = {}, 0, [], [], [], []
        self.own = set() if start else bound(node) | set(everything(node.args))
        self.boxed = set()
        if not start:
            inner = [x for x in ast.walk(node) if x is not node and isinstance(x, FUNCS)]
            for f in inner:
                mine = bound(f) | set(everything(f.args))
                for x in ast.walk(f):
                    if isinstance(x, ast.Name) and x.id in self.own and x.id not in mine: self.boxed.add(x.id)
                    if isinstance(x, ast.Nonlocal): self.boxed |= set(x.names) & self.own

    # -- steps
    def reg(self): self.n += 1; return self.n - 1
    def do(self, op, *a): self.code.append([op, *a]); return len(self.code) - 1
    def give(self, op, *a): r = self.reg(); self.do(op, r, *a); return r
    def const(self, v): return self.give("const", repr(v))
    def here(self, *at):
        for i in at: self.code[i][-1] = len(self.code)
    def lost(self, what=None):
        """What is not followed is there as it is written, so that it is noticed when it changes."""
        a = self.const(what or ast.unparse(self.now)); r = self.reg(); self.do("put", r, "?", a); return r

    def work(self, text, *args):
        said = self.among("==", args[1], args[0]) if text in ("in", "not in") else [x for a in args for x in self.among("<", a)] if text in ("min", "max") else []
        r = self.give("mix" if text in ("+", "*", "|", "&", "-") else "work", text, *args, *said); self.asked(r, text, *args)
        if text in ("in", "not in"):
            if "__contains__" in self.p.methods: at = self.do("branch", r, 0); self.do("send", r, args[1], "__contains__", args[0]); self.here(at)
        return r
    def asked(self, r, text, *args):
        for m in SAYS.get(text, []):
            l = args[::-1] if m[0] == "<" else args; m = m.lstrip("<")
            if m in self.p.methods and l: at = self.do("branch", r, 0); self.do("send", r, l[0], m, *l[1:]); self.here(at)
    def pick(self, text, l, more, by):
        """One of these, or of what is in the only one. Which one depends on all of them, and on what they have been asked."""
        said = [x for a in (l if len(l) == 1 else [self.lit("list", [(self.const(i), x) for i, x in enumerate(l)])]) for x in self.among("+" if text == "sum" else "<", a)]; k = self.work("one of", *l, *more, *by, *said)
        return self.give("mix", text, k, *([self.give("take", l[0], k)] if len(l) == 1 else l), *more, *(said if text == "sum" else []))
    def among(self, text, o, x=None):
        """The same, with what is in something."""
        if not any(m.lstrip("<") in self.p.methods for m in SAYS[text]): return []
        y = self.give("take", o, self.const("any")); r = self.reg(); self.asked(r, text, y, y if x is None else x); return [r]
    def union(self, *l):
        r = self.reg(); self.do("move", r, l[0])
        for x in l[1:]: at = self.do("branch", r, 0); self.do("move", r, x); self.here(at)
        return r
    def made(self, kind): d = self.give("make", kind); self.do("put", d, "^", self.give("read", kind)); return d
    def walked(self, r):
        """What is in it, also if it is the program that says so."""
        if not {"__iter__", "__next__"} & self.p.methods.keys(): return r
        l = self.made("list"); x, top, out = self.each(r); self.do("fill", l, self.const("next"), x); self.do("jump", top); self.here(out); return self.union(r, l)

    def fn(self, node, name, cls=None, params_=None, body=None):
        f = Function(self.p, self, self.module, name, node, node, cls=cls); f.function(); r = self.reg()
        self.do("func", r, f.id, *[self.capture(n) for n in f.holds]); return r

    def capture(self, n):
        """What a function inside this one holds on to: the box of a variable."""
        if isinstance(n, ast.AST): return self.expr(n)
        if n in self.own: return self.box(n)
        return self.held(n)
    def held(self, n):
        if n not in self.holds: self.holds.append(n)
        return self.give("held", self.holds.index(n))
    def box(self, n): return self.regs["[" + n]

    def scope(self, n):
        """Where a name lives: here, in a function around this one, or in the module."""
        if not self.start and n in self.own: return "own"
        f = self.outer
        while f and not f.start:
            if n in f.own: return "outer"
            f = f.outer
        return "module"

    def load(self, n):
        for a in reversed(self.alias):
            if n in a: return a[n]
        s = self.scope(n)
        if s == "own":
            if n in self.boxed: return self.give("get", self.box(n), "value")
            if n not in self.regs: self.regs[n] = self.reg()
            return self.regs[n]
        if s == "outer": return self.give("get", self.held(n), "value")
        v = f"{self.module}.{n}"
        if v in self.p.vars: return self.give("read", v)
        return None
    def store(self, n, r):
        for a in reversed(self.alias):
            if n in a: self.do("move", a[n], r); return
        s = self.scope(n)
        if s == "own":
            if n in self.boxed: self.do("put", self.box(n), "value", r)
            else:
                if n not in self.regs: self.regs[n] = self.reg()
                self.do("move", self.regs[n], r)
        elif s == "outer": self.do("put", self.held(n), "value", r)
        else:
            v = f"{self.module}.{n}"; self.p.vars.setdefault(v); self.do("write", v, r)

    # -- whole functions
    def whole(self):
        own = bound(self.node)
        for x in ast.walk(self.node):
            if isinstance(x, ast.Global): own |= set(x.names)
        for n in sorted(own): self.p.vars.setdefault(f"{self.module}.{n}")
        self.block(self.node.body); self.finish()
    def function(self):
        a = self.node.args; names = [x.arg for x in a.posonlyargs + a.args]; fixed = len(names); rest = a.vararg and a.vararg.arg; named = a.kwarg and a.kwarg.arg
        names += [f"*{i}" for i in range(MANY)] if rest else []; only = len(names); names += [x.arg for x in a.kwonlyargs]; more = [n for n in self.p.named if n not in names] if named else []; names = names + more; self.n = len(names); self.names = names
        for i, n in enumerate(names):
            if n in self.own and n not in more: self.regs[n] = i
        if rest: self.regs[rest] = self.lit("tuple", [(self.const(i), fixed + i) for i in range(MANY)])
        if named: self.regs[named] = self.lit("dict", [(f"[{n!r}]", names.index(n)) for n in more])
        for n in sorted(self.boxed):
            b = self.give("make", n); self.regs["[" + n] = b
            if n in self.regs: self.do("put", b, "value", self.regs[n])
        if self.cls is not None and (strange(self.node.name) or {last(d) for d in self.node.decorator_list} - DECORATED): self.lost("called in a way of its own")
        gives = dict(zip([x.arg for x in (a.posonlyargs + a.args)][::-1], a.defaults[::-1])); gives.update({x.arg: d for x, d in zip(a.kwonlyargs, a.kw_defaults) if d})
        for n, d in gives.items():
            c = self.give("work", "is missing", self.regs[n]); at = self.do("branch", c, 0); skip = self.do("jump", 0); self.here(at)
            # It is worked out once, where the function is made.
            v = self.const(d.value) if isinstance(d, ast.Constant) else self.held(d)
            self.do("put", self.box(n), "value", v) if n in self.boxed else self.do("move", self.regs[n], v)
            self.here(skip)
        self.gives = self.made("list") if yields(self.node) else None
        if self.cls is not None and any(last(d) == "classmethod" for d in getattr(self.node, "decorator_list", [])):
            # It can have been called on one of them.
            c = self.regs[names[0]] if names else self.reg(); self.do("move", c, self.union(c, self.give("get", c, "^"), self.load(self.cls.name)))
        if isinstance(self.node, ast.Lambda): self.do("ret", self.expr(self.node.body))
        else: self.block(self.node.body)
        self.finish()
    def finish(self):
        self.p.fns.append({"name": self.id, "params": 0 if self.start else len(self.names), "start": self.start, "names": ([] if self.start else self.names) + [h if isinstance(h, str) else "default" for h in self.holds], "code": self.code + [["ret", self.reg() if getattr(self, "gives", None) is None else self.gives]], "tries": self.tries})

    # -- statements
    def block(self, l):
        for s in l: self.stat(s)
    def stat(self, s):
        self.now = s
        m = getattr(self, "s_" + type(s).__name__, None)
        if m: m(s)
        else: self.lost()
    def s_Pass(self, s): pass
    def s_Expr(self, s):
        if not isinstance(s.value, ast.Constant): self.expr(s.value)
    def s_Assign(self, s):
        if isinstance(s.value, ast.Call) and self.dotted(s.value.func) == "collections.namedtuple" and isinstance(s.targets[0], ast.Name) and len(s.value.args) == 2 and not s.value.keywords and isinstance(s.value.args[1], (ast.Constant, ast.List, ast.Tuple)):
            n = ast.literal_eval(s.value.args[1]); c = ast.ClassDef(s.targets[0].id, [], [], [ast.AnnAssign(ast.Name(x, ast.Store()), ast.Constant(None), None, 1) for x in (n.replace(",", " ").split() if isinstance(n, str) else n)], []); c.few = True; self.p.classes[c.name] = c; self.s_ClassDef(c); return
        v = self.expr(s.value, s.targets[0])
        for t in s.targets: self.assign(t, v)
    def s_AnnAssign(self, s):
        if s.value: self.assign(s.target, self.expr(s.value, s.target))
    def s_AugAssign(self, s):
        if isinstance(s.target, ast.Name): self.store(s.target.id, self.more(s, self.expr(ast.Name(s.target.id, ast.Load())))); return
        o = self.expr(s.target.value); k = None if isinstance(s.target, ast.Attribute) else self.key(s.target.slice)
        old = self.fetch(s.target, o, k); self.drop(s.target, o, k, self.more(s, old))
    def more(self, s, old):
        """What is there is made more, if it can be, like a list."""
        t = OPS[type(s.op)]; v = self.expr(s.value); r = self.work(t, old, v); self.asked(r, t + "=", old, v)
        if t in ("+", "|", "*", "&", "-", "^"): self.do("fill", self.union(old, self.made("list")), self.const("next"), self.give("take", v, self.const("next")))
        return r
    def s_Return(self, s):
        r = self.expr(s.value) if s.value else self.const(None); r = r if self.gives is None else self.gives
        for c in reversed(self.cleanups): c()
        self.do("ret", r)
    def s_Raise(self, s): self.do("fail", self.expr(s.exc) if s.exc else self.caught if hasattr(self, "caught") else self.const(None))
    def s_Assert(self, s):
        at = self.do("branch", self.expr(s.test), 0); self.do("fail", self.expr(s.msg) if s.msg else self.const("assert")); self.here(at)
    def s_Global(self, s): pass
    s_Nonlocal = s_Global
    def s_Delete(self, s):
        for t in s.targets:
            if isinstance(t, ast.Name): self.store(t.id, self.const("deleted"))
            elif isinstance(t, ast.Subscript) and "__delitem__" in self.p.methods: o = self.expr(t.value); k = self.expr(t.slice); self.give("send", o, "__delitem__", k); self.do("fill", o, k, self.const("deleted"))
            else: self.assign(t, self.const("deleted"))
    def s_If(self, s):
        at = self.do("branch", self.truth(s.test), 0); self.block(s.orelse); end = self.do("jump", 0); self.here(at); self.block(s.body); self.here(end)
    def loop(self, top, body, orelse, out):
        self.ends.append((top, [], len(self.cleanups))); self.block(body); self.do("jump", top); self.here(*out); self.block(orelse); self.here(*self.ends.pop()[1])
    def s_While(self, s):
        top = len(self.code); c = self.truth(s.test); at = self.do("branch", c, 0); out = self.do("jump", 0); self.here(at); self.loop(top, s.body, s.orelse, [out])
    def s_For(self, s):
        x, top, out = self.each(s.iter); self.assign(s.target, x); self.loop(top, s.body, s.orelse, [out])
    def each(self, it):
        r = self.expr(it) if isinstance(it, ast.AST) else it
        for m in ("__iter__", "__aiter__"):
            if m in self.p.methods: r = self.union(self.give("send", r, m), r)
        top = len(self.code); x = self.give("send", r, "(next)")
        for m in ("__next__", "__anext__"):
            if m in self.p.methods: c = self.do("branch", x, 0); self.do("send", x, r, m); self.here(c)
        at = self.do("branch", x, 0); out = self.do("jump", 0); self.here(at); return x, top, out
    def s_AsyncFor(self, s): self.do("wait"); self.s_For(s)
    def leave(self, k):
        for c in reversed(self.cleanups[k:]): c()
    def s_Break(self, s): self.leave(self.ends[-1][2]); self.ends[-1][1].append(self.do("jump", 0))
    def s_Continue(self, s): self.leave(self.ends[-1][2]); self.do("jump", self.ends[-1][0])
    def guarded(self, body, clean):
        """What has to be done at the end, however it ends."""
        a = len(self.code); self.cleanups.append(clean); body(); self.cleanups.pop(); b = len(self.code); clean(); end = self.do("jump", 0); e = self.reg(); self.tries.append([a, b, len(self.code), e]); clean(); self.do("fail", e); self.here(end)
    def s_With(self, s, k=0):
        if k == len(s.items): self.block(s.body); return
        i = s.items[k]; m = self.expr(i.context_expr); a = "a" if isinstance(s, ast.AsyncWith) else ""
        if a: self.do("wait")
        if isinstance(i.context_expr, ast.Call) and last(i.context_expr) in self.p.contexts:
            if i.optional_vars: self.assign(i.optional_vars, self.give("take", m, self.const("next")))
            self.s_With(s, k + 1); return
        v = self.give("send", m, f"__{a}enter__")
        if i.optional_vars: self.assign(i.optional_vars, v)
        self.guarded(lambda: self.s_With(s, k + 1), lambda: self.give("send", m, f"__{a}exit__"))
    def s_AsyncWith(self, s): self.s_With(s)
    def s_Try(self, s):
        if s.finalbody: self.guarded(lambda: self.attempt(s), lambda: self.block(s.finalbody))
        else: self.attempt(s)
    def attempt(self, s):
        if not s.handlers: self.block(s.body); return
        a = len(self.code); self.block(s.body); b = len(self.code); self.block(s.orelse); ends = [self.do("jump", 0)]; e = self.reg(); self.tries.append([a, b, len(self.code), e]); was = getattr(self, "caught", None); self.caught = e
        for h in s.handlers:
            skip = None
            if h.type: at = self.do("branch", self.work("is a", e, self.expr(h.type)), 0); skip = self.do("jump", 0); self.here(at)
            if h.name: self.store(h.name, e)
            self.block(h.body); ends.append(self.do("jump", 0))
            if skip is not None: self.here(skip)
        self.do("fail", e); self.caught = was; self.here(*ends)
    def s_Import(self, s):
        for a in s.names:
            n = a.asname or a.name.split(".")[0]; self.store(n, self.const("module " + (a.name if a.asname else n)))
    def s_ImportFrom(self, s):
        for a in s.names:
            if s.module in self.p.modules: self.p.vars.setdefault(f"{s.module}.{a.name}"); self.store(a.asname or a.name, self.give("read", f"{s.module}.{a.name}"))
            else: self.store(a.asname or a.name, self.const(f"{s.module}.{a.name}"))
    def s_FunctionDef(self, s):
        f = self.fn(s, self.inner(s.name))
        for d in reversed(s.decorator_list):
            n = self.dotted(d.func if isinstance(d, ast.Call) else d)
            if n in ("contextlib.contextmanager", "contextlib.asynccontextmanager"):
                if any(isinstance(x, ast.Try) and x.handlers for x in ast.walk(s)): self.lost()
            elif n in ("functools.wraps", "abc.abstractmethod", "typing.overload"): pass
            elif n in ("functools.lru_cache", "functools.cache"): f = self.remembered(f)
            else: f = self.give("apply", self.expr(d), f) if not self.dotted(d) else self.ask(self.dotted(d), [f])
        self.store(s.name, f)
    s_AsyncFunctionDef = s_FunctionDef
    def inner(self, n): return f"{self.title}.{n}"

    def s_ClassDef(self, c):
        r = self.give("make", "class " + c.name); self.do("write" if self.start else "move", *([f"{self.module}.{c.name}", r] if self.start else [r, r]))
        if self.start: self.p.vars.setdefault(f"{self.module}.{c.name}")
        fields = [x for x in c.body if isinstance(x, ast.AnnAssign)]; body = list(c.body); made = False
        if any(strange(m.name) for m in c.body if isinstance(m, FUNCS)) or c.keywords and any(k.arg != "metaclass" or last(k.value) != "ABCMeta" for k in c.keywords): self.lost("class " + c.name)
        few = hasattr(c, "few") or any(self.dotted(b) == "typing.NamedTuple" for b in c.bases)
        if few: made = True
        for d in c.decorator_list:
            if self.dotted(d.func if isinstance(d, ast.Call) else d) in ("dataclasses.dataclass", "dataclass"): made = True
            else: self.lost("class " + c.name + " " + ast.unparse(d))
        if made:
            for f in fields:
                if f.value and isinstance(f.value, ast.Call) and any(k.arg == "default_factory" for k in f.value.keywords): f.make = [k.value for k in f.value.keywords if k.arg == "default_factory"][0]
            args = ast.arguments(posonlyargs=[], args=[ast.arg("self")] + [ast.arg(f.target.id) for f in fields], kwonlyargs=[], kw_defaults=[], defaults=[])
            sets = []
            for f in fields:
                v = ast.Name(f.target.id, ast.Load())
                if hasattr(f, "make"): v = ast.IfExp(ast.Call(ast.Name("bool", ast.Load()), [v], []), v, ast.Call(f.make, [], []))
                elif f.value: v = ast.IfExp(ast.Compare(v, [ast.Is()], [ast.Constant("missing")]), f.value, v)
                sets.append(ast.Assign([ast.Attribute(ast.Name("self", ast.Load()), f.target.id, ast.Store())] + ([ast.Subscript(ast.Name("self", ast.Load()), ast.Constant(len(sets)), ast.Store())] if few else []), v))
            body = [x for x in body if x not in fields] + [ast.FunctionDef("__init__", args, sets or [ast.Pass()], [], None)]
        for b in c.bases:
            d = self.dotted(b); self.do("put", r, "^", self.give("read", LIB["like"].get(d, d)) if LIB["like"].get(d, d) in LIB["classes"] else self.const("the " + d) if d else self.expr(b))
            if d in ("enum.Enum", "enum.IntEnum", "enum.StrEnum", "enum.Flag", "enum.IntFlag"):
                all_ = [ast.Attribute(ast.Name("self", ast.Load()), t.id, ast.Load()) for x in c.body if isinstance(x, ast.Assign) for t in x.targets if isinstance(t, ast.Name)]
                self.do("put", r, "(next)", self.fn(ast.FunctionDef("(next)", ast.arguments(posonlyargs=[], args=[ast.arg("self")], kwonlyargs=[], kw_defaults=[], defaults=[]), [ast.Return(ast.BoolOp(ast.Or(), all_ + [ast.Constant(None)]))], [], None), f"{self.title}.{c.name}.(next)", cls=c))
        for x in body:
            if isinstance(x, (ast.FunctionDef, ast.AsyncFunctionDef)):
                ways = {last(d) if not isinstance(d, ast.Call) else None for d in x.decorator_list}; put = "=" if "setter" in ways else ""
                if ways - DECORATED: self.lost("method " + x.name)
                if "staticmethod" in ways: x = ast.copy_location(ast.FunctionDef(x.name, ast.arguments(posonlyargs=[ast.arg("(class)")] + x.args.posonlyargs, args=x.args.args, vararg=x.args.vararg, kwonlyargs=x.args.kwonlyargs, kw_defaults=x.args.kw_defaults, kwarg=x.args.kwarg, defaults=x.args.defaults), x.body, x.decorator_list, None), x)
                self.do("put", r, x.name + put, self.fn(x, f"{self.title}.{c.name}.{x.name}{put}", cls=c))
            elif isinstance(x, ast.Assign) and all(isinstance(t, ast.Name) for t in x.targets):
                v = self.expr(x.value)
                for t in x.targets: self.do("put", r, t.id, v)
            elif isinstance(x, ast.AnnAssign):
                if x.value: self.do("put", r, x.target.id, self.expr(x.value))
            elif isinstance(x, ast.Pass) or isinstance(x, ast.Expr) and isinstance(x.value, ast.Constant): pass
            else: self.lost()
        # What happens when the class is called: something is made, and filled.
        init = self.find(c, "__init__") if not made else ast.FunctionDef("__init__", args, [], [], None); names = params(init.args)[1:] if init else []
        k = self.p.name(f"{self.title}.{c.name}()"); n = len(names); self.p.via[k] = [f"{self.title}.{c.name}.__init__"]
        code = [["held", n, 0], ["make", n + 1, c.name], ["put", n + 1, "^", n]] + ([["send", n + 2, n + 1, "__init__", *range(n)]] if init else []) + [["ret", n + 1]]
        self.p.fns.append({"name": k, "params": n, "names": names + ["class"], "code": code}); f = self.reg(); self.do("func", f, k, r); self.do("put", r, "()", f)
        if "__call__" in {m.name for m in body if isinstance(m, FUNCS)}: self.do("put", r, "(self)", self.give("get", r, "__call__"))
        if not self.start: self.store(c.name, r)
    def find(self, c, n):
        for x in c.body:
            if isinstance(x, FUNCS) and x.name == n: return x
        for b in c.bases:
            if isinstance(b, ast.Name) and b.id in self.p.classes and self.p.classes[b.id] is not c:
                f = self.find(self.p.classes[b.id], n)
                if f: return f

    # -- where things are put
    def assign(self, t, v):
        if isinstance(t, ast.Name): self.store(t.id, v)
        elif isinstance(t, (ast.Tuple, ast.List)):
            v = self.walked(v)
            for i, x in enumerate(t.elts):
                if isinstance(x, ast.Starred): self.assign(x.value, self.give("lib", "copy", "list.rest", v, self.const(i)))
                elif any(isinstance(y, ast.Starred) for y in t.elts[:i]): self.assign(x, self.give("take", v, self.const(f"{i - len(t.elts)}")))
                else: self.assign(x, self.give("take", v, self.const(i)))
        elif isinstance(t, (ast.Attribute, ast.Subscript)):
            o = self.expr(t.value); self.drop(t, o, None if isinstance(t, ast.Attribute) else self.key(t.slice), v)
        else: self.lost()
    def key(self, k):
        """A field with a name of its own where the name is written there, and otherwise what it is worked out from."""
        if isinstance(k, ast.Constant) and isinstance(k.value, str): return f"[{k.value!r}]"
        r = self.expr(k)
        if "__hash__" in self.p.methods: self.work("hash", r); self.asked(self.reg(), "==", r, r)
        return r
    def drop(self, t, o, k, v):
        if isinstance(t, ast.Attribute):
            if "__setattr__" in self.p.methods: self.lost()
            self.do("put", o, t.attr, v)
            if t.attr in self.p.setters: self.give("send", o, t.attr + "=", v); self.p.asks.setdefault(t.attr + "=", {"looks": 1, "calm": 1, "plain": 1})
        elif isinstance(t.slice, ast.Slice): self.do("fill", o, k, self.give("take", self.walked(v), self.const("next")))
        elif isinstance(k, str):
            if "__setitem__" in self.p.methods: self.give("send", o, "__setitem__", self.const(k), v)
            self.do("put", o, k, v)
        else:
            if "__setitem__" in self.p.methods: self.give("send", o, "__setitem__", k, v)
            self.do("fill", o, k, v); self.under(o, t.slice, k)
    def fetch(self, t, o, k):
        if isinstance(t, ast.Attribute): return self.attr(o, t.attr)
        r = self.give("get", o, k) if isinstance(k, str) else self.give("take", o, k)
        if "__getitem__" in self.p.methods: at = self.do("branch", r, 0); self.do("send", r, o, "__getitem__", self.const(k) if isinstance(k, str) else k); self.here(at)
        return r
    def attr(self, o, n):
        r = self.give("get", o, n)
        if n in self.p.properties: at = self.do("branch", r, 0); self.do("send", r, o, n); self.here(at)
        elif n in self.p.methods:
            # A method that is not called here remembers whom it belongs to.
            k = self.p.methods[n]; f = self.p.name(f"{self.title}.~{n}"); self.p.via[f] = [n]; self.p.fns.append({"name": f, "params": k, "names": [str(i) for i in range(k)] + ["self"], "code": [["held", k, 0], ["send", k + 1, k, n, *range(k)], ["ret", k + 1]]})
            at = self.do("branch", r, 0); self.do("func", r, f, o); self.here(at)
        return r

    # -- what is worked out
    def truth(self, e): return self.true(self.expr(e))
    def true(self, r): return self.work("bool", r) if {"__bool__", "__len__"} & self.p.methods.keys() else r
    def dotted(self, e):
        """`json.dumps`, if `json` is a module from elsewhere, and names that come with the language."""
        path = []
        while isinstance(e, ast.Attribute): path.append(e.attr); e = e.value
        if not isinstance(e, ast.Name) or any(e.id in a for a in self.alias): return None
        if self.scope(e.id) != "module": return None
        m = self.imports().get(e.id)
        if m: return ".".join([m] + path[::-1])
        if f"{self.module}.{e.id}" in self.p.vars: return None
        return ".".join([e.id] + path[::-1])
    def imports(self):
        f = self
        while f.outer: f = f.outer
        if not hasattr(f, "known"):
            f.known = {}
            for x in ast.walk(f.node):
                if isinstance(x, ast.Import):
                    for a in x.names:
                        if a.name not in self.p.modules: f.known[a.asname or a.name.split(".")[0]] = a.name if a.asname else a.name.split(".")[0]
                if isinstance(x, ast.ImportFrom) and x.module not in self.p.modules:
                    for a in x.names: f.known[a.asname or a.name] = f"{x.module}.{a.name}"
        return f.known

    def expr(self, e, to=None):
        m = getattr(self, "e_" + type(e).__name__, None)
        self.to = to
        return m(e) if m else self.lost()
    def e_Constant(self, e): return self.const(e.value)
    def e_Name(self, e):
        d = self.dotted(e)
        if d:
            if d in LIB["values"]: return self.const(d)
            return self.const("the " + d) if d in LIB["calls"] or hasattr(builtins, d) else self.thing(d)
        r = self.load(e.id)
        return r if r is not None else self.lost()
    def e_Attribute(self, e):
        d = self.dotted(e)
        if d: return self.thing(d) if d not in LIB["calls"] else self.const("the " + d)
        if isinstance(e.value, ast.Name) and e.value.id in self.p.modules: self.p.vars.setdefault(f"{e.value.id}.{e.attr}"); return self.give("read", f"{e.value.id}.{e.attr}")
        return self.attr(self.expr(e.value), e.attr)
    def e_Subscript(self, e):
        o = self.expr(e.value)
        if isinstance(e.slice, ast.Slice): return self.give("lib", "copy", "list.part", o, *[self.expr(x) for x in (e.slice.lower, e.slice.upper, e.slice.step) if x])
        return self.fetch(e, o, self.key(e.slice))
    def e_BinOp(self, e): a = self.expr(e.left); return self.work(OPS[type(e.op)], a, self.expr(e.right))
    def e_UnaryOp(self, e): return self.work(OPS[type(e.op)], self.truth(e.operand) if isinstance(e.op, ast.Not) else self.expr(e.operand))
    def e_Compare(self, e):
        l = self.expr(e.left); r = None
        for o, x in zip(e.ops, e.comparators):
            x = self.expr(x); c = self.work(OPS[type(o)], l, x); r = c if r is None else self.work("and", r, c); l = x
        return r
    def e_BoolOp(self, e):
        d = self.reg(); self.do("move", d, self.expr(e.values[0])); ends = []
        for v in e.values[1:]:
            at = self.do("branch", self.true(d), 0)
            if isinstance(e.op, ast.Or): ends.append(at)
            else: ends.append(self.do("jump", 0)); self.here(at)
            self.do("move", d, self.expr(v))
        self.here(*ends); return d
    def e_IfExp(self, e):
        d = self.reg(); at = self.do("branch", self.truth(e.test), 0); self.do("move", d, self.expr(e.orelse)); end = self.do("jump", 0); self.here(at); self.do("move", d, self.expr(e.body)); self.here(end); return d
    def e_JoinedStr(self, e):
        text, args = "", []
        for v in e.values:
            if isinstance(v, ast.Constant): text += v.value.replace("{", "{{")
            else: text += "{" + (ast.unparse(v.format_spec) if v.format_spec else "") + "}"; args.append(self.work("text", self.expr(v.value)) if {"__str__", "__repr__", "__format__"} & self.p.methods.keys() else self.expr(v.value))
        return self.give("work", "text " + text, *args)
    def lit(self, kind, items):
        d = self.give("make", kind); self.do("put", d, "^", self.give("read", kind))
        for k, v in items:
            if isinstance(v, list): self.do("fill", d, self.give("work", "name", v[0]), self.give("take", self.walked(v[0]), self.const("next")))
            elif isinstance(k, str): self.do("put", d, k, v)
            else: self.do("fill", d, k, v)
        return d
    def e_List(self, e, kind="list"): return self.lit(kind, [(self.const(i), [self.expr(x.value)] if isinstance(x, ast.Starred) else self.expr(x)) for i, x in enumerate(e.elts)])
    def e_Tuple(self, e): return self.e_List(e, "tuple")
    def e_Set(self, e): return self.e_List(e, "set")
    def e_Dict(self, e):
        l = [(k, self.key(k) if k else None, self.expr(v) if k else [self.expr(v)]) for k, v in zip(e.keys, e.values)]; d = self.lit("dict", [x[1:] for x in l])
        for k, r, _ in l: self.under(d, k, r)
        return d
    def under(self, d, k, r):
        """What something is kept under is in it too, and not only the name of it."""
        if k and not isinstance(k, (ast.Constant, ast.JoinedStr)): self.do("fill", d, r, r)
    def comp(self, e, kind, put):
        d = self.give("make", kind); self.do("put", d, "^", self.give("read", kind)); self.gen(e, 0, lambda: put(d)); return d
    def gen(self, e, k, put):
        if k == len(e.generators): put(); return
        g = e.generators[k]; x, top, out = self.each(g.iter); names = {n.id: self.reg() for n in ast.walk(g.target) if isinstance(n, ast.Name)}; self.alias.append(names); self.assign(g.target, x)
        for c in g.ifs: at = self.do("branch", self.truth(c), 0); self.do("jump", top); self.here(at)
        self.gen(e, k + 1, put); self.alias.pop(); self.do("jump", top); self.here(out)
    def e_ListComp(self, e, kind="list"): return self.comp(e, kind, lambda d: self.do("fill", d, self.const("next"), self.expr(e.elt)))
    def e_SetComp(self, e): return self.e_ListComp(e, "set")
    def e_GeneratorExp(self, e):
        if id(e) not in self.p.eager: self.lost()
        return self.e_ListComp(e)
    def pair(self, d, e): k = self.expr(e.key); self.do("fill", d, k, self.expr(e.value)); self.under(d, e.key, k)
    def e_DictComp(self, e): return self.comp(e, "dict", lambda d: self.pair(d, e))
    def e_Lambda(self, e):
        t = self.to; n = ast.unparse(t) if t is not None and not isinstance(t, str) else t or ""
        if any(x.id in a for x in ast.walk(e) if isinstance(x, ast.Name) for a in self.alias): return self.lost()
        return self.fn(e, self.inner(f"~{n}"))
    def e_Starred(self, e): return self.lost()
    def e_Slice(self, e): return self.give("work", "slice", *[self.expr(x) for x in (e.lower, e.upper, e.step) if x])
    def e_Yield(self, e): self.do("fill", self.gives, self.const("next"), self.expr(e.value) if e.value else self.const(None)); return self.const("nothing")
    def e_YieldFrom(self, e): x, top, out = self.each(e.value); self.do("fill", self.gives, self.const("next"), x); self.do("jump", top); self.here(out); return self.const("nothing")
    def e_Await(self, e): r = self.call(e.value, True) if isinstance(e.value, ast.Call) else self.expr(e.value); self.do("wait"); return r
    def e_NamedExpr(self, e): r = self.expr(e.value); self.store(e.target.id, r); return r
    def e_Call(self, e): return self.call(e, False)

    def func(self, what, holds, n, code, **more):
        """A function that is not written anywhere. What it holds comes after what it is given."""
        k = self.p.name(f"{self.title}.~{what}"); self.p.via[k] = []; self.p.fns.append({"name": k, "params": n, "names": [str(i) for i in range(n)] + [str(i) for i in range(len(holds))], "foreign": True, "code": [["held", n + i, i] for i in range(len(holds))] + code, **more}); return self.give("func", k, *holds)
    def remembered(self, f):
        """What it gave is kept, and given again for the same."""
        d = self.made("dict"); k = MANY + 2; return self.func("kept", [f, d], MANY, [["work", k, "what it is given", *range(MANY)], ["take", k + 1, MANY + 1, k], ["branch", k + 1, 7], ["apply", k + 1, MANY, *range(MANY)], ["fill", MANY + 1, k, k + 1], ["ret", k + 1]])
    def ask(self, name, args):
        return self.give("ask", name, *args)
    def thing(self, name):
        """Something of another module that is only named here, not called."""
        self.p.asks.setdefault("the " + name, {"looks": 1, "calm": 1}); return self.give("ask", "the " + name)
    def call(self, e, now):
        d = self.dotted(e.func); name = last(e)
        def args():
            out = []
            for a in e.args:
                if isinstance(a, ast.Starred): v = self.walked(self.expr(a.value)); out += [self.give("take", v, self.const(i)) for i in range(MANY)]
                else: out.append(self.expr(a, d or name or ""))
            return out
        def named():
            out = []
            for k in e.keywords:
                if k.arg: out.append([k.arg, self.expr(k.value, k.arg)]); continue
                v = self.expr(k.value); l = sorted(self.p.takes.get(name, set()) | set(self.p.named if name in self.p.takes else self.p.every))
                if len(l) > 200 or d: self.lost()
                else: out += [[n, self.give("get", v, f"[{n!r}]")] for n in l]
            return out
        if name in self.p.steps and id(e) not in self.p.eager and not d: self.lost()
        if d:
            if d == "super": return self.lost()
            if d in ("getattr", "setattr", "hasattr", "delattr") and len(e.args) > 1 and isinstance(e.args[1], ast.Constant) and isinstance(e.args[1].value, str) and not e.keywords:
                o = self.expr(e.args[0]); n = e.args[1].value
                if d == "setattr": self.drop(ast.Attribute(e.args[0], n), o, None, self.expr(e.args[2])); return self.const(None)
                if d == "delattr": self.do("put", o, n, self.const("deleted")); return self.const(None)
                r = self.attr(o, n); return self.give("work", "is there", r) if d == "hasattr" else self.union(r, self.expr(e.args[2])) if len(e.args) > 2 else r
            if d == "functools.partial" and e.args: a = args(); k = named(); n = len(a) + len(k); return self.func("partial", a + [x for _, x in k], MANY, [["apply", MANY + n, MANY, *range(MANY + 1, MANY + len(a)), *range(MANY), *[[x, MANY + len(a) + i] for i, (x, _) in enumerate(k)]], ["ret", MANY + n]])
            if d == "functools.reduce" and len(e.args) > 1: a = args(); return self.give("lib", "reduce", "list.reduce", self.walked(a[1]), a[0], *a[2:])
            if d in ("asyncio.create_task", "asyncio.ensure_future", "asyncio.gather", "asyncio.wait_for", "asyncio.shield") and all(isinstance(x, ast.Call) and last(x) in self.p.later for x in (e.args if d == "asyncio.gather" else e.args[:1])):
                # What is begun here goes on by itself, and is there when somebody waits for it.
                l = [self.call(x, True) for x in (e.args if d == "asyncio.gather" else e.args[:1])]; self.do("wait"); return self.lit("list", [(self.const(i), x) for i, x in enumerate(l)]) if d == "asyncio.gather" else l[0]
            if d == "asyncio.run" and len(e.args) == 1 and isinstance(e.args[0], ast.Call): r = self.call(e.args[0], True); self.do("wait"); return r
            if failing(d): a = args(); o = self.give("make", "error"); self.do("put", o, "^", self.const("the " + d)); self.do("put", o, "args", self.lit("tuple", [(self.const(i), x) for i, x in enumerate(a)])); return o
            by = []
            if d in ("min", "max", "sorted") and any(k.arg == "key" for k in e.keywords): by = self.each_calls([self.walked(self.expr(e.args[0])), [self.expr(k.value) for k in e.keywords if k.arg == "key"][0]])
            a = args(); k = named()
            if d in ("min", "max", "sum") and a: n = 1 if d == "sum" else len(a); return self.pick(d, [self.walked(x) for x in a[:n]], a[n:] + [x for w, x in k if w != "key"], by)
            a += [x for _, x in k] + by; kind = LIB["calls"].get(d)
            if kind and not kind.startswith(("work", "kind", "length")) or d in ("any", "all", "map", "filter"): a = [self.walked(x) for x in a]
            if d == "sorted": a += self.among("<", a[0])
            if kind == "work": return self.work(d, *a)
            if kind == "kind": return self.give("work", d, *a)
            if kind and kind.startswith("length"):
                return self.work("len", *a) if "__len__" in self.p.methods else self.give("lib", "length", "len", *a)
            if kind:
                k, c = (kind + " list").split()[:2]
                return self.give("lib", k, c if not (k == "pairs") else d, *a) if a or k == "filled" else self.lit(c, [])
            if d == "iter" and len(a) == 1: return self.union(self.give("send", a[0], "__iter__"), a[0]) if "__iter__" in self.p.methods else a[0]
            if d == "next":
                r = self.give("send", a[0], "(next)")
                if "__next__" in self.p.methods: at = self.do("branch", r, 0); self.do("send", r, a[0], "__next__"); self.here(at)
                return self.union(r, *a[1:])
            if d in ("map", "filter"): return self.give("lib", "each", "list." + d, a[1], a[0]) if len(a) == 2 else self.lost()
            if d in ("getattr", "setattr", "eval", "exec", "globals", "locals", "vars", "delattr", "__import__", "compile"): return self.lost()
            return self.ask(d, a)
        f = e.func
        if isinstance(f, ast.Attribute):
            if isinstance(f.value, ast.Call) and isinstance(f.value.func, ast.Name) and f.value.func.id == "super" and self.cls is not None:
                me = self.load(params(self.node.args)[0])
                if f.attr == "__init__" and all(self.dotted(b) for b in self.cls.bases) and all(failing(self.dotted(b)) or self.dotted(b) in ("object", "abc.ABC", "typing.Generic", "typing.Protocol") for b in self.cls.bases):
                    self.do("put", me, "args", self.lit("tuple", [(self.const(i), x) for i, x in enumerate(args())])); named(); return self.const(None)
                up = self.give("get", self.load(self.cls.name), "^")
                return self.give("apply", self.give("get", up, f.attr), me, *args(), *named())
            if isinstance(f.value, ast.Name) and f.value.id in self.p.modules and self.scope(f.value.id) == "module": return self.give("apply", self.expr(f), *args(), *named())
            o = self.expr(f.value)
            by = self.among("==", o, self.expr(e.args[0])) if f.attr in ("index", "remove", "count") and e.args else self.among("<", o) if f.attr == "sort" else []
            a = args(); k = named() if f.attr != "update" or "update" in self.p.methods else []
            if f.attr in ("extend", "update", "join"): a = [self.walked(x) for x in a]
            if f.attr == "update" and not k and e.keywords: a.append(self.lit("dict", [(f"[{x.arg!r}]", self.expr(x.value)) if x.arg else (None, [self.expr(x.value)]) for x in e.keywords]))
            # A method that is called by its class is given whom it belongs to.
            if f.attr in self.p.methods and f.attr not in self.p.static and (isinstance(f.value, ast.Name) and f.value.id in self.p.classes or self.p.valued and a and not (isinstance(f.value, ast.Name) and f.value.id == "self")):
                g = self.give("get", o, f.attr)
                if isinstance(f.value, ast.Name) and f.value.id in self.p.classes: return self.give("apply", g, *a, *k)
                c = self.give("work", "is a", o, self.const("class")); at = self.do("branch", c, 0); skip = self.do("jump", 0); self.here(at); self.give("apply", g, *a, *k); self.here(skip)
            path = f"{f.value.attr}.{f.attr}" if isinstance(f.value, ast.Attribute) else None
            if path in self.p.asks: r = self.ask(path, [o, *a, *[x if isinstance(x, int) else x[1] for x in k]])
            else:
                if f.attr == "sort" and k: by += self.each_calls([o, [x for n, x in k if n == "key"][0]]) if any(n == "key" for n, _ in k) else [k[0][1]]
                r = self.reg(); self.do("send", r, o, f.attr, *a, *by, *(k if f.attr != "sort" else []))
            if f.attr in LIB["lists"]: l = self.lit("list", [(self.const("parts"), r)]); at = self.do("branch", r, 0); self.do("move", r, l); self.here(at)
            if f.attr in self.p.later and not now: self.lost()
            return r
        t = self.expr(f); a = args(); k = named()
        if isinstance(f, ast.Name) and f.id in self.p.later and not now: self.lost()
        return self.give("apply", t, *a, *k)
    def each_calls(self, a): return [self.give("lib", "each", "list.key", a[0], a[-1])]


if __name__ == "__main__":
    files = [(os.path.splitext(os.path.basename(f))[0], open(f, encoding="utf-8").read()) for f in sys.argv[1:]]
    json.dump(Program(files).json(), sys.stdout)
