// What React does with what it is given, as a small program of its own. This is all that is known about React anywhere. The library itself is part of the surroundings, like the page: its file never
// changes while the program runs, and its code is not looked at. languages/js/parts.js says how such a model is read.
//
// Everything is shown once more after each update. So what was only made to be shown, such as a text or what a button calls, is never kept, and what comes of it is found by going through all of it.
const model = `
/** What of it stays, for anything that can be shown: a piece, or a list. A field is what it stands in, if that gives back what is written in it. */
function inside(c, field) {
  if (c?.$whole) return c.$whole(field);
  $leaf(c, field); let all, x; for (let i = 0; (x = $things(c, i)); i++) all = $tie('row', 0, [i], { all, it: inside(x, field) }); return all;
}
/** A part of the program that is shown. */
function element(type, props, key) {
  const e = { type, key, props };
  e.$whole = (field) => { const part = type.$part ?? type; type.$same?.(props, props); return $tie('part', 0, [type, key], { shown: inside(part(props), field) }); };
  $copied(e); return e;
}
function keeper() { return { $whole() { return $tie('keeps', 1, []); } }; }
/** What the page calls when something happens. */
function happens(f) { $wait(); if ($event()) f?.($event()); }
function attach(ref, el) { if (typeof ref === 'function') $function(ref)(el); else if (ref) $other(ref).current = el; }
function changed(now, was) { return !was || !now || $work('another', $all(now, 0), $all(was, 0)); }

function useState(first) {
  if (!own) { const s = { value: undefined }; s.value = typeof first === 'function' ? $function(first)() : $other(first); s.set = (next) => { s.value = typeof next === 'function' ? $function(next)(s.value) : $other(next); }; own = s; }
  return [own.value, own.set];
}
function useReducer(step, first, begin) {
  if (!own) { const s = { value: undefined, step }; s.value = begin ? begin(first) : first; s.send = (a) => { s.value = s.step(s.value, a); }; own = s; }
  own.step = step; return [own.value, own.send];
}
function useMemo(make, deps) { own ??= { value: undefined, deps: undefined }; if (changed(deps, own.deps)) { own.value = make(); own.deps = deps; } return own.value; }
function useCallback(f, deps) { own ??= { value: undefined, deps: undefined }; if (changed(deps, own.deps)) { own.value = f; own.deps = deps; } return own.value; }
function useRef(first) { own ??= { current: first }; return own; }
function useEffect(run, deps) {
  own ??= { deps: undefined, end: undefined }; if (changed(deps, own.deps)) { own.deps = deps; $wait(); own.end?.(); own.end = run(); }
  if ($event()) own.end?.();
}
function useImperativeHandle(ref, make, deps) { useEffect(() => { attach(ref, make()); }, deps); }
function useContext(c) { return c.value; }
function useId() { own ??= { value: $work('id') }; return own.value; }
function useTransition() { own ??= { busy: false }; return [own.busy, run]; }
function useDeferredValue(v) { own ??= { value: v }; own.value = v; return own.value; }
function useSyncExternalStore(listen, now) { own ??= { value: undefined, listen: undefined, end: undefined }; own.value = now(); if (changed([listen], [own.listen])) { own.listen = listen; $wait(); own.end?.(); own.end = listen(() => { own.value = now(); }); } if ($event()) own.end?.(); return own.value; }
function nothing() {}
function run(f) { return f(); }
function createContext(first) { const c = { value: first }; c.$part = (props) => { c.value = props.value; return props.children; }; c.Provider = { $part: c.$part }; c.Consumer = { $part: (props) => props.children(c.value) }; return c; }
function memo(f, same) { return { $part: f, $same: same }; }
function forwardRef(f) { return { $part: (props) => f(props, props.ref) }; }
function createPortal(c, at, key) { const e = { type: 'portal', key, props: c }; e.$whole = () => $tie('portal', 1, [at, key], { shown: inside(c, undefined) }); $copied(e); return e; }
function createRoot(at) { const root = { shown: undefined, tree: undefined }; root.render = (e) => { root.shown = e; $later(() => { root.tree = inside(root.shown, undefined); }); }; root.unmount = () => { root.shown = undefined; }; return root; }
`;
const same = (names) => Object.fromEntries(names.trim().split(/\s+/).map((n) => [n, n]));
/** What each name is: a function of the model, `element` for what makes a piece, or `group` for a piece that only holds others. */
const names = {
  'react': { createElement: 'element rest', Fragment: 'group', StrictMode: 'group', ...same('useState useReducer useMemo useCallback useRef useEffect useImperativeHandle useContext useId useTransition useDeferredValue useSyncExternalStore createContext memo forwardRef'), useLayoutEffect: 'useEffect', useInsertionEffect: 'useEffect', useDebugValue: 'nothing', startTransition: 'run' },
  'react/jsx-runtime': { jsx: 'element', jsxs: 'element', Fragment: 'group' },
  'react-dom': { createPortal: 'createPortal', flushSync: 'run' },
  'react-dom/client': { createRoot: 'createRoot' },
};
export const react = Object.fromEntries(Object.entries(names).map(([k, v]) => [k, { names: v, model }]));
/** Shows everything once more, as React may do at any time. This is added to the file of the library. A part is left out when nothing above it has changed, so
 *  each part hears of the version through a context, which changes nothing about what React keeps for it. `''` is what all of it has in common. */
export const again = { 'react-dom/client': {
  '': `import * as R0 from 'react'; import * as D0 from 'react-dom'; const R = R0.default ?? R0, Version = R.createContext(0), roots = new Set(); let version = 0; const draw = (r) => r.render0(R.createElement(Version.Provider, { value: version }, r.last));
    (globalThis[Symbol.for('midair.shown')] ??= new Set()).add({ look() { R.useContext(Version); }, again() { version++; (D0.default ?? D0).flushSync(() => roots.forEach(draw)); } });
    const begin = (root) => { const r = { last: null, render0: root.render.bind(root) }, unmount = root.unmount; root.render = (x) => { r.last = x; roots.add(r); draw(r); }; root.unmount = function () { roots.delete(r); return unmount.call(root); }; return root; };`,
  createRoot: '(...a) => begin(M.createRoot(...a))' } };
