// Step 0. A window sends how long something took, and a program behind it stores it. Version A sends 7 seconds and its writer makes
// 7,000 milliseconds of it. Version B sends 7,000 milliseconds and its writer stores them as they are. Every order in which things can
// happen is tried, the shortest first, so what is found is the smallest schedule that goes wrong. No clock, no network, no chance.
const send = { A: () => 7, B: () => 7000 }, write = { A: (v) => v * 1000, B: (v) => v };

/** Ways to change both halves. Each says which steps of a change are possible in a state. */
export const ways = {
  // Each half takes the new version when it hears of it.
  independent: (s) => [s.window === 'A' && ['window becomes B', { ...s, window: 'B' }], s.writer === 'A' && ['writer becomes B', { ...s, writer: 'B' }]],
  // Both are ready and change in the same instant: what a readiness barrier gives.
  together: (s) => [s.window === 'A' && ['both become B', { ...s, window: 'B', writer: 'B' }]],
  // Nobody starts anything new, all that is under way comes to its end, answers included, and then both change.
  drained: (s) => [!s.closed && s.window === 'A' && ['close', { ...s, closed: true }], s.closed && !s.way.length && ['both become B, open', { ...s, window: 'B', writer: 'B', closed: false }]],
};

const moves = (s, way) => [
  s.saves < 2 && !s.closed && ['save', { ...s, saves: s.saves + 1, way: [...s.way, { to: 'writer', v: send[s.window](), by: s.window }] }],
  ...s.way.map((m, i) => { const way = s.way.filter((_, k) => k !== i); return m.to === 'writer'
    ? [`deliver to writer ${s.writer}`, { ...s, way: [...way, { to: 'window', by: m.by }], stored: [...s.stored, write[s.writer](m.v)] }]
    : [`reply to window ${s.window}`, { ...s, way, mixed: s.mixed || m.by !== s.window, heard: s.heard + 1 }]; }),
  ...ways[way](s),
].filter(Boolean);

/** Looks at every order. Gives the shortest one that stores a wrong value, the shortest in which one save saw two versions, and whether B was ever reached. */
export function explore(way) {
  const first = { window: 'A', writer: 'A', closed: false, saves: 0, way: [], stored: [], heard: 0, mixed: false }, seen = new Set([JSON.stringify(first)]);
  const out = { states: 0, wrong: null, mixed: null, reached: false, lost: null }; let now = [[first, []]];
  while (now.length) { const next = []; for (const [s, path] of now) {
    out.states++; if (s.window === 'B' && s.writer === 'B') out.reached = true;
    if (!out.wrong && s.stored.some((v) => v !== 7000)) out.wrong = { path, stored: s.stored }; if (!out.mixed && s.mixed) out.mixed = { path };
    const can = moves(s, way); if (!can.length && (s.heard !== s.saves || s.stored.length !== s.saves)) out.lost ??= { path };
    for (const [name, t] of can) { const k = JSON.stringify(t); if (!seen.has(k)) { seen.add(k); next.push([t, [...path, name]]); } }
  } now = next; }
  return out;
}
if (process.argv[1] === new URL(import.meta.url).pathname) for (const w in ways) console.log(w, JSON.stringify(explore(w), null, 1));
