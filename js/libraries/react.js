// What React does with what it is given, in words that the build understands. This is all that is known about React anywhere. The library itself is part of
// the surroundings, like the page: its file never changes while the program runs, and its code is not looked at.
//
//   shows   makes a piece of view. What is only shown is not kept. Which pieces there are, in which order and with which keys decides what stays, so that counts.
//   view    a kind of view that only groups what is in it.
//   piece   a part that the library itself has. Everything it is given counts.
//   part    makes something that can be shown out of a function.
//   keeps   what it is given, or what a function gives back to it, stays for later.
//   holds   a function is held, to be called later. What it gives back is not kept.
//   uses    nothing stays.
export const react = {
  'react': { createElement: 'shows rest', Fragment: 'view', StrictMode: 'view', Suspense: 'piece', memo: 'part', forwardRef: 'part',
    useState: 'keeps', useReducer: 'keeps', useMemo: 'keeps', useRef: 'keeps', useSyncExternalStore: 'keeps', useDeferredValue: 'keeps', useOptimistic: 'keeps', useActionState: 'keeps', createContext: 'keeps', useId: 'keeps', use: 'keeps',
    useCallback: 'holds', useEffect: 'holds', useLayoutEffect: 'holds', useInsertionEffect: 'holds', useContext: 'holds', useTransition: 'holds', useDebugValue: 'uses', startTransition: 'holds' },
  'react/jsx-runtime': { jsx: 'shows', jsxs: 'shows', Fragment: 'view' },
  'react-dom': { createPortal: 'keeps', flushSync: 'holds' },
  'react-dom/client': { createRoot: 'uses' },
};
/** Shows everything once more, as React may do at any time. This is added to the file of the library. A part is left out when nothing above it has changed, so
 *  each part hears of the version through a context, which changes nothing about what React keeps for it. `''` is what all of it has in common. */
export const again = { 'react-dom/client': {
  '': `import * as R0 from 'react'; const R = R0.default ?? R0, Version = R.createContext(0), roots = new Set(); let version = 0; const draw = (r) => r.render0(R.createElement(Version.Provider, { value: version }, r.last));
    (globalThis[Symbol.for('midair.shown')] ??= new Set()).add({ look() { R.useContext(Version); }, again() { version++; roots.forEach(draw); } });
    const begin = (root) => { const r = { last: null, render0: root.render.bind(root) }, unmount = root.unmount; root.render = (x) => { r.last = x; roots.add(r); draw(r); }; root.unmount = function () { roots.delete(r); return unmount.call(root); }; return root; };`,
  createRoot: '(...a) => begin(M.createRoot(...a))' } };
