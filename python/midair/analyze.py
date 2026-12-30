"""Reads a Python project into the same program map the TypeScript adapter produces."""
import ast
import hashlib
import json
import pathlib
import sys


PURE = (ast.Constant, ast.Tuple, ast.UnaryOp, ast.BinOp, ast.Load, ast.operator, ast.unaryop, ast.JoinedStr)


def digest(x):
    return hashlib.sha256(x.encode()).hexdigest()[:16]


def dump(node):
    node = ast.parse(ast.unparse(node))  # drops comments, layout and positions
    for n in ast.walk(node):  # documentation is not behaviour
        b = getattr(n, "body", None)
        if isinstance(b, list) and len(b) > 1 and isinstance(b[0], ast.Expr) and isinstance(b[0].value, ast.Constant) and isinstance(b[0].value.value, str):
            del b[0]
    return ast.dump(node)


def pure(e):
    return e is not None and all(isinstance(n, PURE) for n in ast.walk(e))


def signature(fn):
    a = fn.args
    pos = a.posonlyargs + a.args
    first = len(pos) - len(a.defaults)
    typ = lambda x: ast.unparse(x.annotation) if x.annotation else "any"  # noqa: E731
    params = [{"type": typ(p), "optional": i >= first} for i, p in enumerate(pos)]
    params += [{"type": f"kw {p.arg}: {typ(p)}", "optional": d is not None} for p, d in zip(a.kwonlyargs, a.kw_defaults)]
    if a.vararg or a.kwarg:
        params.append({"type": "any", "optional": True, "rest": True})
    return {"params": params, "returns": ast.unparse(fn.returns) if fn.returns else "any", "async": isinstance(fn, ast.AsyncFunctionDef)}


class Module:
    def __init__(self, name, tree):
        self.name, self.tree = name, tree
        self.units, self.shapes, self.top, self.imports = {}, {}, {}, {}

    def uid(self, n):
        return f"{self.name}#{n}"


def fields_of(cls):
    """Attributes set in __init__ or declared on the class, with their starting values."""
    out = {}
    for s in cls.body:
        if isinstance(s, ast.AnnAssign) and isinstance(s.target, ast.Name):
            out[s.target.id] = {"type": ast.unparse(s.annotation), **({"default": ast.unparse(s.value)} if s.value else {})}
    init = next((s for s in cls.body if isinstance(s, ast.FunctionDef) and s.name == "__init__"), None)
    if init and init.args.args:
        me = init.args.args[0].arg
        for n in ast.walk(init):
            targets = n.targets if isinstance(n, ast.Assign) else [n.target] if isinstance(n, ast.AnnAssign) else []
            for t in targets:
                if isinstance(t, ast.Attribute) and isinstance(t.value, ast.Name) and t.value.id == me and t.attr not in out:
                    f = {"type": ast.unparse(n.annotation) if isinstance(n, ast.AnnAssign) else type(n.value.value).__name__ if isinstance(n.value, ast.Constant) else "any"}
                    v = n.value
                    if v is not None and (pure(v) or isinstance(v, (ast.List, ast.Dict)) and not list(ast.iter_child_nodes(v))[1:]
                                          or isinstance(v, ast.Call) and isinstance(v.func, ast.Name) and v.func.id in ("set", "dict", "list") and not v.args):
                        f["default"] = ast.unparse(v)
                    out[t.attr] = f
    return out


def analyze(root, version):
    root = pathlib.Path(root)
    mods = {}
    for f in sorted(root.rglob("*.py")):
        rel = f.relative_to(root)
        if any(p.startswith(".") or p in ("__pycache__", "node_modules", "releases") for p in rel.parts):
            continue
        name = ".".join(rel.with_suffix("").parts)
        name = name[: -len(".__init__")] if name.endswith(".__init__") else name
        mods[name] = Module(name, ast.parse(f.read_text(encoding="utf8"), str(rel)))

    for m in mods.values():
        for s in m.tree.body:
            if isinstance(s, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                m.top[s.name] = s
            elif isinstance(s, (ast.Assign, ast.AnnAssign)):
                for t in s.targets if isinstance(s, ast.Assign) else [s.target]:
                    for n in ast.walk(t):
                        if isinstance(n, ast.Name):
                            m.top.setdefault(n.id, s)
            elif isinstance(s, ast.ImportFrom):
                base = "." * s.level + (s.module or "")
                if s.level:
                    pkg = m.name.split(".")[: -s.level]
                    base = ".".join(pkg + ([s.module] if s.module else []))
                for a in s.names:
                    m.imports[a.asname or a.name] = (base, a.name)
            elif isinstance(s, ast.Import):
                for a in s.names:
                    m.imports[a.asname or a.name.split(".")[0]] = (a.name if a.asname else a.name.split(".")[0], None)

    owners = {}  # attribute name -> shapes that have it
    for m in mods.values():
        for n, s in m.top.items():
            if isinstance(s, ast.ClassDef):
                fs = fields_of(s)
                m.shapes[m.uid(n)] = {"kind": "class", "module": m.name, "fields": fs}
                for f in fs:
                    owners.setdefault(f, set()).add(m.uid(n))

    methods = {}
    for m in mods.values():
        for n, s in m.top.items():
            if isinstance(s, ast.ClassDef):
                for x in s.body:
                    if isinstance(x, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        methods.setdefault(x.name, set()).add(f"{m.uid(n)}.{x.name}")

    def refs(m, node):
        uses, shapes = set(), {}
        for n in ast.walk(node):
            if isinstance(n, ast.Name):
                if n.id in m.top:
                    uses.add(m.uid(n.id))
                elif n.id in m.imports:
                    b, a = m.imports[n.id]
                    if b in mods and a in mods[b].top:
                        uses.add(f"{b}#{a}")
            elif isinstance(n, ast.Attribute):
                if isinstance(n.value, ast.Name) and n.value.id in m.imports:
                    b, a = m.imports[n.value.id]
                    b = b if a is None else f"{b}.{a}"
                    if b in mods and n.attr in mods[b].top:
                        uses.add(f"{b}#{n.attr}")
                # Python has no static types here, so any object with this attribute might be meant.
                for k in owners.get(n.attr, ()):
                    shapes.setdefault(k, []).append(n.attr)
                uses |= methods.get(n.attr, set())
                if n.attr == "__dict__":
                    for ks in owners.values():
                        for k in ks:
                            shapes.setdefault(k, []).append("*")
            elif isinstance(n, ast.Constant) and isinstance(n.value, str) and n.value in owners:
                for k in owners[n.value]:
                    shapes.setdefault(k, []).append(n.value)
            if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "vars":
                for ks in owners.values():
                    for k in ks:
                        shapes.setdefault(k, []).append("*")
        for x in list(uses):
            b, _, n = x.partition("#")
            if isinstance(mods[b].top.get(n), ast.ClassDef):
                uses.discard(x)
                uses.add(x + ".__class__")
                if any(isinstance(y, ast.FunctionDef) and y.name == "__init__" for y in mods[b].top[n].body):
                    uses.add(x + ".__init__")
        return {"uses": sorted(uses), "shapes": {k: sorted(set(v)) for k, v in shapes.items()}}

    for m in mods.values():
        seen = {}
        for s in m.tree.body:
            if isinstance(s, (ast.FunctionDef, ast.AsyncFunctionDef)):
                r = refs(m, s)
                u = {"module": m.name, "kind": "function", "name": s.name, "hash": digest(dump(s) + str(r["uses"])), "sig": signature(s), **r}
                if s.decorator_list:
                    u["decorated"] = True
                m.units[m.uid(s.name)] = u
            elif isinstance(s, ast.ClassDef):
                skeleton = ast.ClassDef(s.name, s.bases, s.keywords, [x for x in s.body if not isinstance(x, (ast.FunctionDef, ast.AsyncFunctionDef, ast.AnnAssign))] or [ast.Pass()], s.decorator_list, **({"type_params": []} if sys.version_info >= (3, 12) else {}))
                m.units[m.uid(s.name) + ".__class__"] = {"module": m.name, "kind": "class", "name": s.name, "hash": digest(dump(skeleton)), "fixed": "a class's bases, decorators or class-level values changed", **refs(m, skeleton)}
                for x in s.body:
                    if isinstance(x, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        r = refs(m, x)
                        kinds = {ast.unparse(d) for d in x.decorator_list}
                        u = {"module": m.name, "kind": "method", "cls": s.name, "name": x.name, "hash": digest(dump(x) + str(r["uses"])), "sig": signature(x), **r}
                        key = f"{m.uid(s.name)}.{x.name}"
                        while key in m.units:
                            key += "'"  # property getter / setter pairs
                        m.units[key] = u
                        if kinds - {"staticmethod", "classmethod", "property", f"{x.name}.setter"}:
                            u["decorated"] = True
            elif isinstance(s, (ast.Assign, ast.AnnAssign)):
                names = {n.id for t in (s.targets if isinstance(s, ast.Assign) else [s.target]) for n in ast.walk(t) if isinstance(n, ast.Name)}
                val = pure(s.value) and all(n.isupper() for n in names)
                for n in names:
                    m.units[m.uid(n)] = {"module": m.name, "kind": "value" if val else "state", "name": n, "hash": digest(dump(s)), "pure": pure(s.value), "mutable": True, **refs(m, s)}
            elif isinstance(s, (ast.Import, ast.ImportFrom)):
                continue
            elif isinstance(s, ast.Expr) and isinstance(s.value, ast.Constant):
                continue
            else:
                if isinstance(s, ast.If) and ast.unparse(s.test) == "__name__ == '__main__'":
                    continue
                h = digest(dump(s))
                seen[h] = seen.get(h, 0) + 1
                m.units[f"{m.name}!{h}~{seen[h]}"] = {"module": m.name, "kind": "effect", "hash": h, "text": ast.unparse(s).splitlines()[0][:90], **refs(m, s)}

    units, shapes = {}, {}
    for m in mods.values():
        units.update(m.units)
        shapes.update(m.shapes)
    return {"midair": 1, "language": "python", "version": version, "modules": {n: 1 for n in mods}, "units": units, "shapes": shapes}


if __name__ == "__main__":
    json.dump(analyze(sys.argv[1], sys.argv[2]), sys.stdout)
