// The ways between the processes of an application, as the agent uses them. A process is only mourned when nothing more can come from it: its line is closed,
// or there never was one, and none that comes later is listened to.
export function connectPorts() {
  const closed = new Set(), known = new Set(), current = new Map(); let agent;
  return {
    use(a) { agent = a; }, mourn(k) { if (!known.has(k)) closed.add(k); if (closed.has(k)) queueMicrotask(() => agent.gone(k)); },
    add(role, to, line) { if (closed.has(to)) { line.close(); return; } known.add(to); let live = true; line.on((m) => agent.arrive(role, m)); line.closed(() => { if (!live) return; live = false; closed.add(to); if (current.get(role) === to) agent.parted(role); agent.gone(to); }); current.set(role, to); agent.channel(role, to, line.post); },
  };
}
