import * as $ from 'svelte/internal/client';
import { getContext, setContext, onDestroy } from 'svelte';
const K = Symbol('midair');
// Svelte's own wrapper for replacing a component on the page.
export default {
  hold(run, place, gone) {
    const make = () => $.hmr((at, props) => {
      let p = at.$midair; $.push({}, true);
      try { if (!p) { p = place(getContext(K), props); at.$midair = p; } setContext(K, p); return run(p, [at, props]); } finally { $.pop(); }
    }), w = make();
    return [w, () => w[$.HMR].update(make())];
  },
};
