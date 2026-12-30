import { createSignal, createMemo, createContext, createComponent, useContext, onCleanup, untrack } from 'solid-js';
const C = createContext(null);
export default {
  hold(run, place, gone) {
    const [n, set] = createSignal(0);
    return [(props) => {
      const p = untrack(() => place(useContext(C), props)); onCleanup(() => gone(p));
      return createMemo(() => { n(); return untrack(() => createComponent(C.Provider ?? C, { value: p, get children() { return untrack(() => run(p, [props])); } })); });
    }, () => set((x) => x + 1)];
  },
};
