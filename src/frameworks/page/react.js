import { useSyncExternalStore } from 'react';
let tick = 0; const subs = new Set(), on = (f) => { subs.add(f); return () => subs.delete(f); }, now = () => tick, first = () => 0;
export default { see: () => useSyncExternalStore(on, now, first), again: () => { tick++; for (const f of [...subs]) f(); } };
