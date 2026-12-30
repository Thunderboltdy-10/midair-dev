import { shallowRef, getCurrentInstance, nextTick } from 'vue';
const cell = shallowRef(0), known = new Set(), wrapped = new WeakSet(); let updating = false;
/**
 * Vue skips what its compiler calls static, and forgets which piece of the page that is. New code
 * may change it, so once per update everything is compared, and the pieces are found again first.
 * Follows a drawing along the page: `n` is where it should begin. Returns what comes after it.
 */
function find(v, n) {
  if (v === null || typeof v !== 'object') return n;
  if (Array.isArray(v)) { for (const x of v) n = find(x, n); return n; }
  if (v.component) return find(v.component.subTree, n);
  const own = v.el === null; if (own) v.el = n; else n = v.el;
  if (typeof v.type === 'string') { if (Array.isArray(v.children)) find(v.children, n.firstChild); return n.nextSibling; }
  if (Array.isArray(v.children) && !(v.shapeFlag & 64)) { const end = find(v.children, n.nextSibling); if (own) v.anchor = end; } // a list lies between two empty texts
  else if (own && v.staticCount > 1) { let e = n; for (let i = 1; i < v.staticCount; i++) e = e.nextSibling; v.anchor = e; }
  return (v.anchor ?? n)?.nextSibling;
}
/** A drawing says which parts can change. Hide that from the comparison, and put it back afterwards. */
function open(v, put) {
  if (v === null || typeof v !== 'object') return;
  if (Array.isArray(v)) { for (const x of v) open(x, put); return; }
  if (v.dynamicChildren) { const d = v.dynamicChildren; put.push(() => { v.dynamicChildren = d; }); v.dynamicChildren = null; }
  if (Array.isArray(v.children)) open(v.children, put);
}
function wrap(i) {
  if (i.renderCache) i.renderCache.length = 0;
  if (!wrapped.has(i) && i.render) {
    wrapped.add(i); const draw = i.render;
    i.render = function (...a) { if (!updating) return draw.apply(this, a); find(i.subTree, i.subTree.el); const v = draw.apply(this, a); open(v, updating); return v; };
  }
  inner(i.subTree);
}
function inner(v) { if (v === null || typeof v !== 'object') return; if (Array.isArray(v)) return v.forEach(inner); if (v.component) return wrap(v.component); if (v.suspense) return inner(v.suspense.activeBranch); if (Array.isArray(v.children)) v.children.forEach(inner); }
export default {
  see() { cell.value; const i = getCurrentInstance(); if (i) known.add(i); },
  again() {
    for (const i of known) if (i.isUnmounted) known.delete(i); else if (i.isMounted) wrap(i);
    updating = []; cell.value++; nextTick(() => { for (const f of updating) f(); updating = false; });
  },
};
