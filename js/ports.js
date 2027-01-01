// The ways between the processes of an application, as the agent uses them. A process is only mourned when its line is closed: nothing more can come then.
export function connectPorts() {
  const closed = new Set(), current = new Map(); let agent;
  return {
    use(a) { agent = a; }, mourn(k) { if (closed.has(k)) queueMicrotask(() => agent.gone(k)); },
    add(role, to, line) { let live = true; line.on((m) => agent.arrive(role, m)); line.closed(() => { if (!live) return; live = false; closed.add(to); if (current.get(role) === to) agent.parted(role); agent.gone(to); }); current.set(role, to); agent.channel(role, to, line.post); },
  };
}
