// Joins a program to a fleet, so related programs switch at the same moment.
import { randomUUID } from 'node:crypto';
import { $r } from '../runtime/core.js';

export function join(host, { url, name, token = process.env.MIDAIR_FLEET_TOKEN, beatMs = 4000, giveUpMs = 60000 }) {
  const id = randomUUID();
  const post = async (path, body = {}) => {
    const r = await fetch(new URL(path, url), { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ id, fleet: name, app: host.cfg.app, version: $r.version, ...body }), signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error(`fleet: HTTP ${r.status}`); return r.json();
  };
  const beat = setInterval(() => post('/fleet/beat').catch(() => {}), beatMs); beat.unref();
  const joined = post('/fleet/beat').catch(() => {});
  const preparing = { to: null };
  $r.on((e) => { if (e.type === 'ready') preparing.to = e.to; if (e.type === 'failed' && !e.error?.fleet) post('/fleet/ready', { to: e.to, error: e.error?.message ?? 'failed' }).catch(() => {}); if (e.type === 'updated') post('/fleet/beat').catch(() => {}); });
  host.cfg.apply = { ...host.cfg.apply, barrier: async () => {
    await joined; const until = Date.now() + giveUpMs;
    for (;;) {
      const { verdict } = await post('/fleet/ready', { to: preparing.to });
      if (verdict === 'go') return;
      if (verdict === 'abort' || Date.now() > until) throw Object.assign(new Error(`fleet: ${preparing.to} was called off`), { fleet: true });
    }
  } };
  return { id, leave: () => { clearInterval(beat); return post('/fleet/leave'); } };
}
