import { setNavigationBuildId } from 'next/dist/client/navigation-build-id';
// The page runs the new version now. Without this, Next would reload it at the next click.
globalThis[Symbol.for('midair.runtime.1')].turbo = typeof __turbopack_load_by_url__ === 'undefined' ? null : { load: (u) => __turbopack_load_by_url__(u), require: (id) => __turbopack_require__(id) };
let id = null; const load = globalThis.fetch;
export default {
  again(e) {
    if (!e.site?.next) return; if (id === null) globalThis.fetch = (u, o) => (id && o?.headers && 'x-deployment-id' in o.headers ? load(u, { ...o, headers: { ...o.headers, 'x-deployment-id': id } }) : load(u, o));
    id = e.site.next; setNavigationBuildId(id); globalThis.next?.router?.refresh(); // what the server draws
  },
};
