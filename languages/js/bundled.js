// What a bundler puts in front of a program: how a file that fills `module.exports` is run once, and how it is seen by one that imports it. These few functions work on
// fields whose names they are given, which cannot be followed. They are always the same, so each is known by what it says, whatever it is called, and what it does is
// written down in a simpler way. One that differs in anything is read like any other function. test/binding/ways.test.js has the bundler itself write them.
import { inside, read } from '../../js/build/scope.js';

/** As esbuild writes them, and next to that as it does when it makes everything short. */
const TEXT = [`var __create = Object.create; var __defProp = Object.defineProperty; var __getOwnPropDesc = Object.getOwnPropertyDescriptor; var __getOwnPropNames = Object.getOwnPropertyNames; var __getProtoOf = Object.getPrototypeOf; var __hasOwnProp = Object.prototype.hasOwnProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
var __esm = (fn, res, err) => function __init() { if (err) throw err[0]; try { return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res; } catch (e) { throw err = [e], e; } };
var __commonJS = (cb, mod) => function __require() { try { return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports; } catch (e) { throw mod = 0, e; } };
var __export = (target, all) => { for (var name in all) __defProp(target, name, { get: all[name], enumerable: true }); };
var __copyProps = (to, from, except, desc) => { if (from && typeof from === "object" || typeof from === "function") { for (let key of __getOwnPropNames(from)) if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable }); } return to; };
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target, mod));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);`,
`var __create=Object.create;var __defProp=Object.defineProperty;var __getOwnPropDesc=Object.getOwnPropertyDescriptor;var __getOwnPropNames=Object.getOwnPropertyNames;var __getProtoOf=Object.getPrototypeOf,__hasOwnProp=Object.prototype.hasOwnProperty;var __name=(o,r)=>__defProp(o,"name",{value:r,configurable:!0});
var __defNormalProp=(o,r,t)=>r in o?__defProp(o,r,{enumerable:!0,configurable:!0,writable:!0,value:t}):o[r]=t;var __publicField=(o,r,t)=>__defNormalProp(o,typeof r!="symbol"?r+"":r,t);
var __esm=(o,r,t)=>()=>{if(t)throw t[0];try{return o&&(r=o(o=0)),r}catch(e){throw t=[e],e}};var __commonJS=(o,r)=>()=>{try{return r||o((r={exports:{}}).exports,r),r.exports}catch(t){throw r=0,t}};var __export=(o,r)=>{for(var t in r)__defProp(o,t,{get:r[t],enumerable:!0})};
var __copyProps=(o,r,t,e)=>{if(r&&typeof r=="object"||typeof r=="function")for(let p of __getOwnPropNames(r))!__hasOwnProp.call(o,p)&&p!==t&&__defProp(o,p,{get:()=>r[p],enumerable:!(e=__getOwnPropDesc(r,p))||e.enumerable});return o};
var __toESM=(o,r,t)=>(t=o!=null?__create(__getProtoOf(o)):{},__copyProps(r||!o||!o.__esModule?__defProp(t,"default",{value:o,enumerable:!0}):t,o));var __toCommonJS=o=>__copyProps(__defProp({},"__esModule",{value:!0}),o);`,
// Before it remembered that a file had failed.
`var __getOwnPropNames = Object.getOwnPropertyNames; var __esm = (fn, res) => function __init() { return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res; };
var __commonJS = (cb, mod) => function __require() { return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports; };`,
`var __esm=(o,r)=>()=>(o&&(r=o(o=0)),r);var __commonJS=(o,r)=>()=>(r||o((r={exports:{}}).exports,r),r.exports);`];

/** What they do, in the same way as the models in js/libraries. */
export const model = `
function __commonJS(files) { return () => { if (own) return own.exports; const m = { exports: {} }; own = m; try { $function(typeof files === 'function' ? files : $any(files))(m.exports, m); } catch (e) { own = undefined; throw e; } return m.exports; }; }
function __esm(files) { return () => { if (own) return; own = true; $function(typeof files === 'function' ? files : $any(files))(); }; }
function __toESM(mod, whole) { const e = $like(mod); if (whole || !mod || !mod.__esModule) e.default = mod; return e; }
function __toCommonJS(mod) { const e = $like(mod); e.__esModule = true; return e; }
`;
const skip = new Set(['start', 'end', 'loc', 'range', 'raw', 'unit', 'scope', 'ref', 'parent', 'sourceType']);
/** What a piece of text says, whatever the variables in it are called. `named` says which of those around it are known. */
function says(n, named) {
  const seen = new Map(), go = (n) => {
    if (Array.isArray(n)) return `[${n.map(go)}]`; if (!n || typeof n !== 'object') return JSON.stringify(n) ?? '';
    if (n.type === 'Identifier' && n.ref) { const k = named(n.ref); if (k) return `<${k}>`; if (!seen.has(n.ref)) seen.set(n.ref, seen.size); return '%' + seen.get(n.ref); }
    return `{${Object.keys(n).filter((k) => !skip.has(k)).map((k) => k + ':' + go(n[k]))}}`;
  }; return go(n);
}
const SHORT = /^Object\.(create|defineProperty|getOwnPropertyDescriptor|getOwnPropertyNames|getPrototypeOf|prototype\.hasOwnProperty)$/, dotted = (n) => n?.type === 'MemberExpression' && !n.computed ? `${dotted(n.object)}.${n.property.name}` : n?.type === 'Identifier' && !n.ref ? n.name : '?';
/** @returns {Map<any, string>} the variables of a program that hold one of them */
function find(prog, known) {
  const out = new Map(), named = (v) => out.get(v) ?? null;
  for (const s of prog.ast.body) if (s.type === 'VariableDeclaration') for (const d of s.declarations) { if (d.id.type !== 'Identifier' || !d.init || !d.id.ref) continue; const t = dotted(d.init), k = SHORT.test(t) ? t : known(d.id.name, () => says(d.init, named)); if (k) out.set(d.id.ref, k); }
  return out;
}
let KNOWN; const all = () => { if (!KNOWN) { KNOWN = new Map(); for (const t of TEXT) find(read(t, 'bundled.js'), (name, say) => (KNOWN.set(say(), name), name)); } return KNOWN; };
/** Only what nobody gives something new, and what is called and nothing else. */
export function bundled(prog) {
  const has = find(prog, (_, say) => all().get(say())); if (!has.size) return has; const l = [prog.ast];
  for (let n; (n = l.pop());) { l.push(...inside(n)); if (n.type === 'Identifier' && has.has(n.ref) && !(n.parent.type === 'VariableDeclarator' && n.parent.id === n) && !(n.parent.type === 'CallExpression' && n.parent.callee === n) && !SHORT.test(has.get(n.ref))) has.delete(n.ref); } return has;
}
export const isShort = (k) => SHORT.test(k);
