import json, os, sys
from . import start
p = sys.argv[1] if len(sys.argv) > 1 else "midair.json"; c = json.load(open(p, encoding="utf-8")); at = os.path.dirname(os.path.abspath(p))
for k in ("dir", "first"): c[k] = os.path.join(at, c[k])
sys.argv = sys.argv[1:] or [p]; start(c)
