"""Runs a Python program that is updated while it runs.

    python -m midair [midair.json]

The file says where the installation is: {"dir": ..., "first": ..., "url": ...}. Everything that is decided is decided by the engine, which is the same
for every language. See engine/README.md.
"""
import ctypes, json, os, sys, threading

_engine, _mine = None, threading.local()


def _load():
    here = os.path.dirname(os.path.abspath(__file__)); name = {"win32": "midair.dll", "darwin": "libmidair.dylib"}.get(sys.platform, "libmidair.so")
    e = ctypes.CDLL(os.environ.get("MIDAIR_ENGINE") or os.path.join(here, name)); text = [ctypes.c_char_p, ctypes.c_size_t]
    for f, a, r in (("open", text, ctypes.c_void_p), ("read", [ctypes.c_int, *text], ctypes.c_void_p), ("begin", text, ctypes.c_int64), ("less", [ctypes.c_int64], None), ("more", [ctypes.c_int64], None),
                    ("next", [], ctypes.c_void_p), ("did", [ctypes.c_uint64, ctypes.c_uint64, ctypes.c_int, *text], None), ("free", [ctypes.c_void_p], None), ("close", [], None)):
        f = getattr(e, "midair_" + f); f.argtypes, f.restype = a, r
    return e


def _take(p):
    """What the engine gives: whether it went well, a length, and that many bytes."""
    if not p: return None
    head = ctypes.string_at(p, 5); b = ctypes.string_at(p + 5, int.from_bytes(head[1:], "little")); _engine.midair_free(p)
    if not head[0]: raise RuntimeError("midair: " + b.decode("utf-8", "replace"))
    return b


def begin(names):
    """Something that came from outside begins. What it calls belongs to it."""
    if getattr(_mine, "job", None): return None
    _mine.job = True
    try: jobs = [_engine.midair_begin(b, len(b)) for b in (("server:" + n).encode() for n in names)]
    except BaseException: _mine.job = None; raise
    _mine.job = jobs or True; return _mine.job
def end(job):
    if job is not None:
        _mine.job = None
        if job is not True:
            for j in job: _engine.midair_less(j)
def run(names, f):
    j = begin(names)
    try: return f()
    finally: end(j)


def _deeds(running):
    """What the engine asks for is done one after the other, on a thread of its own."""
    import gc
    ready = None
    while (b := _take(_engine.midair_next())) is not None:
        d = json.loads(b); ok, why = True, b""
        try:
            if d["do"] == "load":
                if ready != d["version"]: ready = None; running.prepare(json.loads(_take(_engine.midair_read(1, b"program.json", 12))), d, d["waits"]); ready = d["version"]
            elif d["do"] == "convert": ok = running.next is not None
            elif d["do"] == "switch": running.switch(); ready = None
            elif d["do"] == "drop": pass
        except BaseException as e: ok, why = False, f"{type(e).__name__}: {e}".encode()
        _engine.midair_did(d["attempt"], d["deed"], ok, why, len(why))


def start(config):
    global _engine
    import builtins
    from . import change
    _engine = _load(); c = json.dumps(config).encode(); _take(_engine.midair_open(c, len(c)))
    builtins.__midair_begin__, builtins.__midair_end__, builtins.__midair_run__ = begin, end, run
    image = json.loads(_take(_engine.midair_read(0, b"program.json", 12))); r = change.Running(image, image["main"])
    threading.Thread(target=_deeds, args=(r,), name="midair", daemon=True).start(); r.start()
