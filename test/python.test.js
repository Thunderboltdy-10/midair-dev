import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepare } from '../src/python.js';
const lib = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../python');

async function py(versions, driver) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-py-')), src = path.join(dir, 'src'), first = path.join(dir, 'run');
  const put = (d, files) => { for (const f in files) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), files[f]); } };
  try {
    let prev = null; const plans = [];
    versions.forEach(({ files, decisions }, i) => {
      put(src, files); if (!i) put(first, files);
      if (decisions) fs.writeFileSync(path.join(dir, 'dec.py'), decisions); else fs.rmSync(path.join(dir, 'dec.py'), { force: true });
      const r = prepare(src, `${i + 1}`, prev, { decisionsFile: path.join(dir, 'dec.py') }); prev = r.map; plans.push(r.plan);
      if (i) { if (!r.update) throw new Error('not live ' + JSON.stringify([r.plan.questions.map((q) => q.ask), r.plan.blockers])); fs.writeFileSync(path.join(dir, `u${i + 1}.json`), JSON.stringify(r.update)); }
    });
    fs.writeFileSync(path.join(first, 'drive.py'), `import json, sys, time, threading, asyncio\nimport midair\nmidair.live('1')\ndef say(x): print('@' + json.dumps(x), flush=True)\ndef update(n): return midair.apply(r'${dir}/u%d.json' % n)\n${driver}`);
    const out = await new Promise((res, rej) => { const c = spawn(process.env.PYTHON ?? 'python', ['drive.py'], { cwd: first, env: { ...process.env, PYTHONPATH: lib } }); let o = '', e = ''; const t = setTimeout(() => c.kill(), 150000); c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (e += d)); c.on('exit', (code) => { clearTimeout(t); code === 0 ? res(o.split(/\r?\n/).filter((l) => l[0] === '@').map((l) => JSON.parse(l.slice(1)))) : rej(new Error(`exit ${code}\n${o}${e}`)); }); });
    return { out, plans };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('Python: functions, classes, data, state and new files, using the same planner', async () => {
  const { out, plans } = await py([
    { files: { 'app.py': `import tax\nusers = []\nRATE = 2\nclass Base:\n    def hi(self): return 'base'\nclass User(Base):\n    def __init__(self, name):\n        self.name = name\n    def hi(self): return super().hi() + ':' + self.name\n    @property\n    def tag(self): return '<' + self.name + '>'\n    @staticmethod\n    def make(n): return User(n)\ndef add(n):\n    users.append(User(n))\n    return len(users)\ndef price(n): return tax.add(n) * RATE\n`, 'tax.py': `def add(n): return n + 1\n` } },
    { files: { 'app.py': `import tax\nimport extra\nfrom math import floor\nusers = []\nseen = {}\nRATE = 3\nclass Base:\n    def hi(self): return 'BASE'\nclass User(Base):\n    def __init__(self, first, last=''):\n        self.first = first\n        self.last = last\n        self.visits = 0\n    def hi(self): return super().hi() + ':' + self.last + str(self.visits)\n    @property\n    def tag(self): return '[' + self.first + ']'\n    @staticmethod\n    def make(n): return User(*n.split(' '))\n    def visit(self):\n        self.visits += 1\n        return self.visits\nclass Fresh(User):\n    def hi(self): return 'fresh ' + super().hi()\ndef add(n):\n    users.append(User(*n.split(' ')))\n    seen[n] = floor(1.5)\n    return len(users) * 10 + len(seen)\ndef price(n, extra_cost=1): return tax.add(n) * RATE + extra_cost + extra.bonus()\ndef dump(): return [sorted(vars(u)) for u in users]\n`, 'tax.py': `def add(n): return n + 2\n`, 'extra.py': `def bonus(): return 1000\n` }, decisions: `def split(old):\n    first, last = old.name.split(' ')\n    return {'first': first, 'last': last}\nshapes = {'app#User': {'up': split}}\n` },
  ], `
import app
app.add('Ann Lee'); app.add('Bo Ray')
u = app.users[0]; hi = u.hi; price = app.price; make = app.User.make
say([hi(), u.tag, price(1)])
r = update(2)
say([hi(), u.tag, price(1), make('Cy Fox').last, u.visit(), u.visit()])
say([app.add('Di Kay'), app.dump(), app.Fresh('a', 'b').hi(), isinstance(u, app.User)])
say(max(s['switchMs'] for s in r['steps']))
`);
  assert.deepEqual(out[0], ['base:Ann Lee', '<Ann Lee>', 4]);
  assert.deepEqual(out[1], ['BASE:Lee0', '[Ann]', 1010, 'Fox', 1, 2]);
  assert.deepEqual(out[2], [31, Array(3).fill(['first', 'last', 'visits']), 'fresh BASE:b0', true]);
  assert.ok(out[3] < 100, // a slow computer may pause it, so this only finds something that is far too slow
     `switch took ${out[3]}ms`);
  assert.ok(plans[1].steps.some((s) => s.op === 'add'));
});

// `paused`: the computer stops the update for a while at the worst moments, between looking and switching, and between the parts of a switch.
const PAUSED = `
from midair import runtime as _rt
def _slow(f, ms):
    def g(*a, **k):
        r = f(*a, **k); time.sleep(ms / 1000); return r
    return g
_rt._running, _rt._flip, _rt._hook = _slow(_rt._running, 30), _slow(_rt._flip, 15), _slow(_rt._hook, 15)
`;
for (const paused of [false, true]) for (const mode of ['overlap', 'quiet']) test(`Python: 8 busy threads and asyncio tasks never see half an update (${mode}${paused ? ', update paused at the worst moments' : ''})`, async (t) => {
  // In quiet mode the group also loses a data field, so old and new code may not run side by side.
  const data = (n) => mode === 'quiet' ? `class Box:\n    def __init__(self):\n        self.${n > 1 ? 'new' : 'old'} = ${n}\nbox = Box()\n` : '';
  const use = (n) => mode === 'quiet' ? `box.${n > 1 ? 'new' : 'old'} * 0 + ` : '';
  const v = (n) => data(n) + `import asyncio, time\ndef pair(${n > 1 ? 'a, b' : 'a'}): return ${n > 1 ? `(${use(n)}a, b)` : `(${use(n)}a, a)`}\ndef sync():\n    x = pair(${n > 1 ? '2, 2' : '1'})\n    s = 0\n    for i in range(200): s += i\n${paused ? '    time.sleep(0.004)\n' : ''}    y = pair(${n > 1 ? '2, 2' : '1'})\n    return x + y\nasync def slow():\n    x = pair(${n > 1 ? '2, 2' : '1'})\n    await asyncio.sleep(0.02)\n    return x + pair(${n > 1 ? '2, 2' : '1'})\n`;
  const { out, plans } = await py([{ files: { 'app.py': v(1) } }, { files: { 'app.py': v(2) }, decisions: mode === 'quiet' ? `shapes = {'app#Box': {'up': lambda o: {'new': o.old}}}\n` : null }], `${paused ? PAUSED : ''}
import app
stop = False; bad = []; counts = {1: 0, 2: 0}
def work():
    while not stop:
        try:
            r = app.sync()
            if len(set(r)) != 1: bad.append(r)
            counts[r[0]] += 1
        except Exception as e: bad.append(repr(e))
        ${paused ? 'time.sleep(0.03)' : 'pass'} # with breaks, there are moments in which nothing old runs
def aio():
    async def one():
        while not stop:
            try:
                r = await app.slow()
                if len(set(r)) != 1: bad.append(r)
            except Exception as e: bad.append(repr(e))
            await asyncio.sleep(0.03)
    async def main(): await asyncio.gather(one(), one())
    asyncio.run(main())
ts = [threading.Thread(target=work) for _ in range(${paused ? 3 : 8})] + [threading.Thread(target=aio)]
[x.start() for x in ts]
time.sleep(1)
try: r = update(2); err = None
except Exception as e: r = None; err = str(e)
time.sleep(1); stop = True; [x.join() for x in ts]
say({'bad': [str(b) for b in bad[:3]], 'n': counts, 'err': err, 'steps': r and [[s['wait'], s['waitedMs'], s['switchMs']] for s in r['steps']]})
`);
  t.diagnostic(JSON.stringify(out[0]));
  assert.equal(plans[1].steps[0].wait, mode); assert.equal(out[0].err, null); assert.deepEqual(out[0].bad, []); assert.ok(out[0].n[1] > 0 && out[0].n[2] > 0);
});
