import { useReducer, useEffect } from 'preact/hooks';
let tick = 0; const subs = new Set();
export default { see: () => { const [n, set] = useReducer(() => tick, tick); useEffect(() => { subs.add(set); if (n !== tick) set(); return () => subs.delete(set); }, []); }, again: () => { tick++; for (const f of [...subs]) f(); } };
