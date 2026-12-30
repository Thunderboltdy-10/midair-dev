import asyncio, inspect, json, math, sys
sys.setrecursionlimit(400)
ABSENT = object()
def shown(v, d=0):
    if v is None or isinstance(v, (bool, str)): return v
    if isinstance(v, (int, float)): return v if isinstance(v, int) and abs(v) < 1 << 53 else str(v) if not math.isfinite(v) else float('%.10g' % v)
    if d > 5: return '…'
    if isinstance(v, (list, tuple)): return [shown(x, d + 1) for x in v]
    if isinstance(v, dict): return {str(k): shown(v[k], d + 1) for k in sorted(v, key=str)}
    if inspect.ismodule(v): return {'#': 'module'}
    if isinstance(v, type): return kind(v, d)
    if inspect.iscoroutine(v): return shown(asyncio.run(v), d)
    if callable(v):
        out = []
        for a in ([], [[], [5], [5, 7], [{'k': 4, 'm': 8}], [[5, 9]]])[d == 0]:
            n = len(log)
            try: out.append([shown(v(*a), d + 1), log[n:]])
            except BaseException: out.append(None)
            del log[n:]
        return {'#': 'fn', 'does': out}
    if hasattr(v, '__dict__'): return {k: shown(x, d + 1) for k, x in sorted(vars(v).items())}
    if hasattr(v, '__iter__') and not isinstance(v, (bytes,)):
        return {'#': 'other', 'like': [shown(x, d + 1) for _, x in zip(range(50), v)]} if not isinstance(v, (set, frozenset)) else sorted((shown(x, d + 1) for x in v), key=str)
    return {'#': type(v).__name__}
def kind(k, d):
    if d or k.__module__ == 'builtins': return {'#': 'class'}
    n = len(log)
    def use(a):
        try: return k(*a)
        except Exception: return None
    does, has = [], {}
    for a in ([], [5]):
        o = use(a); does.append(None if o is None else [shown(o, 1), log[n:]]); del log[n:]
    o = use([5]) or use([]); del log[n:]
    if o is not None:
        for m in sorted(vars(k)):
            if not m.startswith('__') and callable(getattr(o, m, None)): has[m] = shown(getattr(o, m))['does']
    return {'#': 'class', 'does': does, 'has': has}
log = []
steps = [0]
def watch(fr, ev, arg):
    steps[0] += 1
    if steps[0] > 4000: raise RecursionError('too long')
    return watch
def step():
    calls[0] += 1
    if calls[0] > 300: raise RecursionError('too long')
calls = [0]
def p(i, x=None): step(); log.append([i, shown(x, 1)]); return x
def f(x): log.append(['f', shown(x, 1)]); return x + 1
left = [3]
def tick(): left[0] -= 1; log.append(['tick']); return left[0] > 0
def e(): log.append(['e']); return 7
def g(x, w): return x * 10 + w
class C:
    def __init__(self, x): self.v = x
    def w(self, x): return self.v + x
class X(Exception):
    def __init__(self, w=None): self.why = w
class H:
    def __init__(self): self.k, self.m = 4, 8
    def w(self, x): return self.k + x
class cm:
    def __init__(self, x=None): self.x = x; log.append(['cm', shown(x, 1)])
    def __enter__(self): return self.x
    def __exit__(self, *a): return False
async def co_(x): return x
def co(x): step(); return co_(x)
def env(): return dict(a=6, b=3, c=4, d=2.5, i=1, j=-7, s='hey', t='no', l=[5, 9, 2], m=[7, 1], o={'k': 4, 'm': 8}, u={'k': 1, 'z': 5}, y=True, n=False, z=None, r=[{'k': 3}, {'k': 7}], v=[[5, 9], [2, 7]], A=[[4, 0], [6, 6], [1, 8]], C=C, X=X, h=H(), cm=cm, co=co, p=p, f=f, g=g, e=e, tick=tick)
FIXED = {'__name__', 'C', 'X', 'cm', 'co', 'p', 'f', 'g', 'e', 'tick', '__builtins__', 'h_'}
real = sys.stdout
class Out:
    def append(self, x): real.write(json.dumps(x, default=str) + '\n'); real.flush()
out = Out()
# Experiments call functions by name with made-up arguments: nothing they do may leave this process.
closed = False
def guard(event, args):
    if not closed: return
    if event == 'open' and (not isinstance(args[1], str) or set(args[1]) & set('wax+')): raise PermissionError(event)
    if event.split('.')[0] in ('os', 'subprocess', 'socket', 'shutil', 'winreg', '_winapi', 'ctypes', 'ftplib', 'urllib', 'http', 'smtplib', 'tempfile', 'webbrowser', 'signal', 'glob', 'pathlib', 'mmap', 'msvcrt', 'sqlite3', 'imaplib', 'poplib', 'telnetlib', 'nntplib', 'pty', 'fcntl', 'resource', 'syslog', 'faulthandler') and event != 'os.listdir': raise PermissionError(event)
sys.addaudithook(guard)
import io, contextlib, warnings
warnings.simplefilter('ignore')
for code in json.load(sys.stdin):
    w = env(); w['__name__'] = 'x'; log.clear(); left[0] = 3; sys.stdout = io.StringIO()
    try:
        try:
            prog = compile(code, 'x', 'exec'); steps[0] = calls[0] = 0
            if 'while' in code or 'for' in code: sys.settrace(watch)
            closed = True
            try: exec(prog, w)
            finally: closed = False; sys.settrace(None)
            bad = None; thrown = None
        except BaseException as x: bad = type(x).__name__; thrown = shown(x) if bad == 'X' else None
        now = list(log)
        try: out.append({'err': bad, 'thrown': thrown, 'log': now, 'env': {k: shown(v) for k, v in w.items() if k not in FIXED and k != 'q9' and k[:2] != '__'}})
        except BaseException as x: out.append({'err': 'show ' + type(x).__name__})
    finally: sys.stdout = real
