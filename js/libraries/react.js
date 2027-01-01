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
/** Shows everything once more, as React may do at any time. It is added to the file of the library. */
export const again = { 'react-dom/client': { createRoot: `(...a) => { const root = M.createRoot(...a), render = root.render; let last = null; root.render = (x) => { last = x; render.call(root, x); };
  (globalThis[Symbol.for('midair.shown')] ??= new Set()).add(() => { if (last) render.call(root, { ...last, props: { ...last.props } }); }); return root; }` } };
