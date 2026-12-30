// React adapter. Components keep their identity when their code is replaced, so state,
// refs and effects survive. This adds the two things React needs on top: draw again after a
// switch, and start a component fresh when its list of hooks changed.
import { createElement, useSyncExternalStore } from 'react';
import { $r } from '../runtime/core.js';
import { settle } from './swap.js';

let tick = 0;
const subs = new Set();
$r.on((e) => { if (e.type === 'updated') { settle(); tick++; for (const f of subs) f(); } });
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

/** Put around the app: <Live render={() => <App />} /> */
export function Live({ render }) { useSyncExternalStore(subscribe, () => tick, () => 0); return render(); }
/** Same, as a function. */
export const live = (render) => createElement(Live, { render });
/** For a memo() component whose own props did not change: subscribe to updates directly. */
export function useLive() { return useSyncExternalStore(subscribe, () => tick, () => 0); }
