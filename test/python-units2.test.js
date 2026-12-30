// The same change (euros to cents) written in the many ways Python is written. midair must notice
// each of them, also when one place was forgotten, and must stay quiet about ordinary edits.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepare } from '../src/python.js';
import { STYLES, at } from './python-styles.js';

const plan = (a, b) => {
  const s = fs.mkdtempSync(path.join(os.tmpdir(), 'midair-pv-')), put = (x) => { for (const [f, t] of Object.entries(typeof x === 'string' ? { 'app.py': x } : x)) fs.writeFileSync(path.join(s, f), t); };
  try { put(a); const { map } = prepare(s, '1', null); put(b); return prepare(s, '2', JSON.parse(JSON.stringify(map)), {}).plan; } finally { fs.rmSync(s, { recursive: true, force: true }); }
};
const id = (x) => x;
for (const [name, t] of Object.entries(STYLES)) test(`Python takes euros to cents along with ${name}`, () => {
  const old = at(t, id, id), up = (x) => `round(${x} * 100)`, down = (x) => `${x} / 100`;
  for (const [how, a, b] of [['rounded', old, at(t, up, down)], ['plain', old, at(t, (x) => `${x} * 100`, down)], ['back again', at(t, up, down), old]]) {
    const r = plan(a, b); if (name === 'a closure') { assert.equal(r.live, false, how); assert.match(JSON.stringify(r.blockers), /every stored copy/); } else { assert.ok(r.live, `${how}: ${JSON.stringify([r.blockers, r.questions])}`); assert.ok(r.meaning.length, `${how}: went live without converting anything`); }
  }
  const half = plan(old, at(t, (x) => `${x} * 100`, id)); assert.equal(half.live, false, 'readers forgotten: went live unasked'); assert.match(JSON.stringify([half.blockers, half.questions]), /meaning|scale|mean the same/);
  const more = plan(old, typeof old === 'string' ? old + `def other(x): return x * 100\n` : { ...old, 'app.py': old['app.py'] + `def other(x): return x * 100\n` });
  assert.equal(more.live, true, 'an unrelated edit was stopped: ' + JSON.stringify([more.blockers, more.questions]));
});
