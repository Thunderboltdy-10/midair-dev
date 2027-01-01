"""What changes the code of a Python program while it runs. The developer's side uses the same functions to find out whether it can be done.

An image is what is installed: the source of each module, where each function is written and what the map calls it, and which functions are called
from outside. Nothing here decides whether a change may be made. That was decided before, and here it is only carried out.
"""
import ast, builtins, gc, importlib.abc, importlib.util, json, sys, types, weakref

FUNCS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)
OWN = ("list", "dict", "set", "tuple", "deque")  # what the map says of Python itself, and not of the program


class Cannot(Exception): pass


def later(f):
    """Does calling this only make something that runs later?"""
    if isinstance(f, ast.AsyncFunctionDef): return True
    if isinstance(f, ast.Lambda): return any(isinstance(x, (ast.Yield, ast.YieldFrom)) for x in ast.walk(f.body))
    todo = list(f.body)
    while todo:
        x = todo.pop()
        if isinstance(x, (ast.Yield, ast.YieldFrom, ast.Await)): return True
        if not isinstance(x, FUNCS + (ast.ClassDef,)): todo.extend(ast.iter_child_nodes(x))
    return False


class Gates(ast.NodeTransformer):
    """What is called from outside says so when it begins, and when it is over."""
    def __init__(self, gates): self.gates = gates
    def both(self, f):
        names = self.gates.get((f.lineno, f.col_offset)); self.generic_visit(f)
        if not names or later(f): return f
        def at(n): return ast.copy_location(n, f.body if isinstance(f, ast.Lambda) else f)
        def call(n, *a): return at(ast.Call(at(ast.Name(n, ast.Load())), list(a), []))
        names = at(ast.Constant(tuple(names)))
        if isinstance(f, ast.Lambda):
            f.body = call("__midair_run__", names, at(ast.Lambda(ast.arguments([], [], None, [], [], None, []), f.body))); return f
        said = f.body[:1] if ast.get_docstring(f, False) is not None else []; rest = f.body[len(said):] or [at(ast.Pass())]
        begin = at(ast.Assign([at(ast.Name("__midair_job__", ast.Store()))], call("__midair_begin__", names)))
        f.body = said + [begin, at(ast.Try(rest, [], [], [at(ast.Expr(call("__midair_end__", at(ast.Name("__midair_job__", ast.Load())))))]))]; return f
    visit_FunctionDef = visit_AsyncFunctionDef = visit_Lambda = both


class Module:
    """One module of an image: its code, and what the map calls each function in it."""
    def __init__(self, image, name):
        self.name, source = name, image["modules"][name]; self.file = f"<{name}.py>"
        places = {(l, c): n for n, (m, l, c) in image["at"].items() if m == name}
        gates = {(l, c): image["gates"][n] for n, (m, l, c) in image["at"].items() if m == name and n in image["gates"]}
        self.tree = ast.parse(source, self.file); self.nodes = {places[x.lineno, x.col_offset]: x for x in ast.walk(self.tree) if isinstance(x, FUNCS) and (x.lineno, x.col_offset) in places}
        self.defaults = {n: ast.dump(f.args) for n, f in self.nodes.items()}; self.simple = {n for n, f in self.nodes.items() if all(d is None or literal(d) for d in f.args.defaults + f.args.kw_defaults)}
        self.open = {n for n, f in self.nodes.items() if not later(f)}
        self.tree = Gates(gates).visit(self.tree); self.codes = {}; self.code = self.compile(self.tree)

    def compile(self, tree):
        """Compiles it, and finds out which code belongs to which function. The same tree is compiled a second time with a number for each function in place of its line."""
        names = {id(f): n for n, f in self.nodes.items()}; list_, was = [None], []
        def number(x, n):
            if isinstance(x, FUNCS + (ast.ClassDef,)): list_.append(names.get(id(x))); n = len(list_) - 1
            if hasattr(x, "lineno"): was.append((x, x.lineno, x.end_lineno, x.col_offset, x.end_col_offset)); x.lineno = x.end_lineno = n + 1; x.col_offset = x.end_col_offset = 0
            for y in ast.iter_child_nodes(x): number(y, n)
        real = compile(tree, self.file, "exec", dont_inherit=True); number(tree, 0)
        try: twin = compile(tree, self.file, "exec", dont_inherit=True)
        finally:
            for x, *at in was: x.lineno, x.end_lineno, x.col_offset, x.end_col_offset = at
        def pair(a, b):
            inner = [[c for c in k.co_consts if isinstance(c, types.CodeType)] for k in (a, b)]
            if len(inner[0]) != len(inner[1]): raise Cannot(f"the functions of {self.name} cannot be told apart")
            for x, y in zip(*inner):
                n = list_[y.co_firstlineno - 1]
                if n and x.co_name != "<genexpr>" and y.co_name == x.co_name and not (x.co_name == "<lambda>" and n in self.codes): self.codes[n] = x
                pair(x, y)
        pair(real, twin); return real

    def statement(self, name):
        """What puts this variable of the module in place, if it is one statement that says all of it."""
        found = [s for s in self.tree.body if name in top(s)]
        if len(found) != 1: raise Cannot(f"{self.name}.{name} is not put in place by one statement")
        return found[0]


def top(s):
    if isinstance(s, (ast.FunctionDef, ast.ClassDef, ast.AsyncFunctionDef)): return {s.name}
    if isinstance(s, (ast.Import, ast.ImportFrom)): return {(a.asname or a.name).split(".")[0] for a in s.names}
    return {x.id for x in ast.walk(s) if isinstance(x, ast.Name) and isinstance(x.ctx, ast.Store)}


def literal(e):
    """A value that is the same whenever it is worked out, and that needs nothing."""
    if isinstance(e, ast.Constant): return True
    if isinstance(e, (ast.List, ast.Tuple, ast.Set)): return all(literal(x) for x in e.elts)
    if isinstance(e, ast.Dict): return all(k is not None and literal(k) and literal(v) for k, v in zip(e.keys, e.values))
    if isinstance(e, ast.UnaryOp): return literal(e.operand)
    if isinstance(e, ast.BinOp): return literal(e.left) and literal(e.right)
    return False


def steps(old, new, plan, said):
    """What is to be done to get from one image to the next, or `Cannot`. `said` are the names of what waits."""
    a = {n: Module(old, n) for n in old["modules"]}; b = {n: Module(new, n) for n in new["modules"]}
    for m, image in ((a, old), (b, new)):
        able = {r for n, rs in image["gates"].items() if n in m[image["at"][n][0]].open for r in rs}
        for r in said:
            if r in image["roots"] and r not in able: raise Cannot(f"nobody can be made to wait before {r}")
    codes, defaults = {}, []
    for m in b.values():
        for n, c in m.codes.items():
            o = next((x for x in a.values() if n in x.codes), None)
            if not o: continue
            if o.codes[n].co_freevars != c.co_freevars: raise Cannot(f"{n} holds on to other variables")
            codes[n] = c
            if o.defaults[n] != m.defaults[n]:
                if n not in m.simple or n not in o.simple: raise Cannot(f"{n} has other values to begin with")
                if [x.arg for x in args(o, n)] != [x.arg for x in args(m, n)] or True: defaults.append((n, m))
    for n in plan["runs"]:
        name = n.removesuffix("()")
        if n.split("/")[0] in OWN: continue
        if name not in b or name in a: raise Cannot(f"{n} would have to run")
    put = []
    for n in plan["cells"]:
        if n.split("/")[0] in OWN or n.endswith(".{class}") or "/class " in n.split(">")[0] and n.split(">")[-1].endswith((".()", ".^", ".(self)")): continue
        where, _, what = n.rpartition(">")
        if not where:
            mod, _, name = n.partition("."); home = next((m for m in sorted(b, key=len, reverse=True) if n.startswith(m + ".")), None)
            if home is None: raise Cannot(f"{n} cannot be put in place")
            if home not in a: continue
            name = n[len(home) + 1:]
            if "." in name or "/" in name:
                if "()" in n: continue  # a field of something that only new code makes
                raise Cannot(f"{n} cannot be put in place")
            s = b[home].statement(name)
            if isinstance(s, (ast.FunctionDef, ast.ClassDef)) and not s.decorator_list or isinstance(s, (ast.Import, ast.ImportFrom)) or isinstance(s, (ast.Assign, ast.AnnAssign)) and s.value is not None and literal(s.value): put.append(("run", home, name, s))
            else: raise Cannot(f"{n} is not a plain value")
        elif "/class " in where:
            home, _, c = where.partition("/class "); field = what[len(f"{home}.{c}."):]
            if home not in a or f"{home}.{c}" in plan["cells"]: continue
            s = b[home].statement(c); inner = [x for x in s.body if field in top(x)] if isinstance(s, ast.ClassDef) else []
            if len(inner) != 1 or not (isinstance(inner[0], ast.FunctionDef) or isinstance(inner[0], ast.Assign) and literal(inner[0].value)): raise Cannot(f"{n} cannot be put in place")
            if any(isinstance(x, ast.Name) and x.id in ("super", "__class__") for x in ast.walk(inner[0])): raise Cannot(f"{n} needs its class")
            put.append(("field", home, c, field, inner[0]))
        elif ".{" in what: continue  # which variables a function holds on to was looked at above
        elif any(where.split("/")[0] == k.split("/")[0] and k != n and what.startswith(k) for k in plan["cells"]): continue  # inside something that is new as a whole
        else: raise Cannot(f"{n} cannot be put in place")
    return b, codes, defaults, put


def args(m, n): a = m.nodes[n].args; return a.posonlyargs + a.args + a.kwonlyargs


class Running:
    """The program in this process, and the code that it has."""
    def __init__(self, image, main):
        self.image, self.main, self.known, self.next = image, main, {}, None
        self.spaces = {}; self.modules = {n: Module(image, n) for n in image["modules"]}; self.learn(self.modules)
        sys.meta_path.insert(0, Finder(self))

    def learn(self, modules):
        for m in modules.values():
            for n, c in m.codes.items(): self.know(n, c)
    def know(self, n, c):
        i = id(c)
        if i not in self.known: self.known[i] = (n, weakref.ref(c, lambda _, i=i: self.known.pop(i, None)))

    def start(self):
        m = types.ModuleType("__main__"); m.__file__ = self.modules[self.main].file; sys.modules["__main__"] = m; self.spaces[self.main] = m.__dict__
        exec(self.modules[self.main].code, m.__dict__)

    def prepare(self, image, plan, waits):
        """Everything that can go wrong goes wrong here, and changes nothing."""
        todo = steps(self.image, image, plan, waits); modules, _, _, put = todo; made = []
        for kind, home, name, *rest in put:
            if home not in self.spaces: continue  # it was never loaded, and will be loaded as it is now
            space = self.spaces[home]
            if kind == "run":
                # A space of its own, which finds what it needs in that of the module, and becomes part of it when the time has come.
                s = rest[0]; code = modules[home].compile(ast.Module([s], [])); own = {}
                if isinstance(s, (ast.Import, ast.ImportFrom)): exec(code, {"__name__": space["__name__"], "__builtins__": builtins}, own)
                else: exec(code, space, own)
                made.append(("var", space, name, own[name]))
            else:
                field, s = rest; code = modules[home].compile(ast.Module([ast.copy_location(ast.ClassDef(name, [], [], [s], [], []), s)], [])); own = {}; exec(code, space, own)
                made.append(("field", space, name, field, own[name].__dict__[field]))
        self.next = (image, todo, made)

    def switch(self):
        image, (modules, codes, defaults, _), made = self.next
        for m in modules.values(): self.learn({0: m})
        for kind, space, name, *rest in made:
            if kind == "var": space[name] = rest[0]
            else: setattr(space[name], rest[0], rest[1])
        other = {n: m for n, m in defaults}; old = [c for _, r in list(self.known.values()) if (c := r()) is not None]
        for f in gc.get_referrers(*old):
            if type(f) is not types.FunctionType: continue
            k = self.known.get(id(f.__code__)); c = k and codes.get(k[0])
            if c is None: continue
            f.__code__ = c
            if k[0] in other:
                a = other[k[0]].nodes[k[0]].args; f.__defaults__ = tuple(eval(compile(ast.Expression(d), "<midair>", "eval")) for d in a.defaults) or None; f.__kwdefaults__ = {x.arg: eval(compile(ast.Expression(d), "<midair>", "eval")) for x, d in zip(a.kwonlyargs, a.kw_defaults) if d} or None
        self.image, self.modules, self.next = image, modules, None


class Finder(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    def __init__(self, running): self.running = running
    def find_spec(self, name, path=None, target=None): return importlib.util.spec_from_loader(name, self) if name in self.running.modules else None
    def exec_module(self, m):
        k = self.running.modules[m.__name__]; self.running.spaces[m.__name__] = m.__dict__; m.__file__ = k.file; exec(k.code, m.__dict__)


if __name__ == "__main__":
    old, new, plan, waits = json.load(sys.stdin)
    try: steps(old, new, plan, waits); print("{}")
    except Cannot as e: print(json.dumps({"cannot": str(e)}))
