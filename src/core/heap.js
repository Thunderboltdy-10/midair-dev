// Data without named types: which stored things lead to which.
//
// An adapter that has no types to go by reports the whole of it once, as a small graph:
//   roots  { 'app#items': 1 }                a variable, and the place it stands for
//   steps  { 1: [['[]', 2]], 2: [['price', 3]] }   from a place, by a name ('[]' any item, '*' any entry), to a place
// and a fact then only says which place it is about: { cell: 3 }.

/** How to get to one place from the variables of a program: the variables that lead there, and only the steps that matter. */
export function route(heap, cell, has = () => true) {
  const from = new Map(); for (const n in heap.steps) for (const [k, to] of heap.steps[n]) { let l = from.get(to); if (!l) from.set(to, l = []); l.push([+n, k]); }
  const near = new Set([cell]), todo = [cell]; for (const c of todo) for (const [n] of from.get(c) ?? []) if (!near.has(n)) { near.add(n); todo.push(n); }
  const graph = {}, names = Object.keys(heap.roots).filter((r) => near.has(heap.roots[r]) && has(r)), seen = new Set(), go = [...new Set(names.map((r) => heap.roots[r]))];
  for (const n of go) { if (seen.has(n)) continue; seen.add(n); const e = (heap.steps[n] ?? []).filter(([, to]) => near.has(to)); if (!e.length) continue; graph[n] = e.map(([k, to]) => (to === cell ? [k, to, 1] : [k, to])); for (const [, to] of e) go.push(to); }
  return { self: names.filter((r) => heap.roots[r] === cell), roots: names.filter((r) => graph[heap.roots[r]]).map((r) => [r, heap.roots[r]]), graph };
}

/** A language without types often leaves it open what a value is: what one version shows about it counts for the other too. */
export function settle(a = {}, b = {}) {
  for (const [x, y] of [[a, b], [b, a]]) for (const id in x) if (x[id].type === '?' && y[id] && y[id].type !== '?') x[id].type = y[id].type;
  for (const x of [a, b]) for (const id in x) if (x[id].type === '?') x[id].type = 'n'; return [a, b];
}
