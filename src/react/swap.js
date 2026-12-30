// Components whose hooks changed get a new identity, which makes React remount them.
import { $r } from '../runtime/core.js';
export const swapped = new Map();
let seen = 0;
export function settle() {
  const list = $r.remounts ?? [];
  for (; seen < list.length; seen++) {
    const f = list[seen]();
    if (typeof f !== 'function') continue;
    const g = function (props) { return f.call(this, props); };
    Object.defineProperty(g, 'name', { value: f.name });
    swapped.set(f, g);
  }
}
export const pick = (type) => (swapped.size && swapped.get(type)) || type;
