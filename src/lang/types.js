// What a type checker knows about a program, for the shared follower. Any typed language can fill this in; nothing in it belongs to one.
//
//   kinds   every type that occurs, once. A type is one of
//             { k: 'n'|'s'|'b', enum?, is? }   a number, text or yes/no; which one, if that is fixed        { s: [ids] }    an object of a declared type (or of one of several)
//             { of } { map } { p }        a list, a table, a value on its way: of the type with that number
//             { tuple: [] } { f: {} }     places and fields that each have a type of their own
//             { any: 1 }                  anything: such a value may have come from outside the program
//   shapes  { id: { field: [the shape that declares it, type] } }
//   files   { id: { at, fns, vars, classes, calls, from, doors } }, all by position in the text that is followed:
//             at       [from, to, type]           the type of what is written there
//             fns      [from, to, name]           what the function with this body is called
//             vars     [from, { id, at, T }]      a variable that outlives the code that made it: its name, where it is, its type
//             classes  [to, shape]                the class that ends here makes objects of this shape
//             calls    [from, to, name]           the function this call leads to
//             made     [from, to]                 the compiler added this, nobody wrote it
//             from     [from, to, name]           what is written here gets its objects from outside the program
//             doors    [from, to, { id, way, type, m, list }]   a value is handed over here, or arrives
export class Types {
  constructor({ kinds, shapes, files }) {
    const all = kinds.map(() => ({})), at = (i) => (i === null || i === undefined ? null : all[i]), bare = (o) => Object.assign(Object.create(null), o), each = (o) => bare(Object.fromEntries(Object.entries(o).map(([k, i]) => [k, at(i)])));
    kinds.forEach((t, i) => { Object.assign(all[i], t); for (const k of ['of', 'map', 'p']) if (k in t) all[i][k] = at(t[k]); if (t.tuple) all[i].tuple = t.tuple.map(at); if (t.f) all[i].f = each(t.f); });
    this.shapes = Object.fromEntries(Object.entries(shapes).map(([id, fs]) => [id, bare(Object.fromEntries(Object.entries(fs).map(([n, [own, i]]) => [n, [own, at(i)]])))]));
    const spans = (l) => new Map((l ?? []).map(([from, to, x]) => [from + ':' + to, x]));
    this.files = Object.fromEntries(Object.entries(files).map(([id, f]) => [id, { at: new Map(f.at.map(([from, to, i]) => [from + ':' + to, at(i)])), fns: spans(f.fns), vars: new Map(f.vars.map(([from, v]) => [from, { ...v, T: at(v.T) }])), classes: new Map(f.classes), calls: f.calls?.length ? spans(f.calls) : null, made: f.made?.length ? spans(f.made.map(([a, b]) => [a, b, 1])) : null, from: f.from?.length ? spans(f.from) : null, doors: f.doors?.length ? spans(f.doors) : null }]));
  }
}
