// From what a translator of some language writes to the form that the core takes (core/Midair/Program.lean). Nothing here knows a language.
//
// A translator gives { roles, fns, vars, asks, known }, where steps are lists such as ['get', d, o, 'name'] with the names of functions, variables and fields
// as texts. What the library of a language does comes from a few kinds, which are the same everywhere (`kinds`): a list of Python and one of Java are
// both something that things are put into and taken out of.
import { createHash } from 'node:crypto';
import { steps } from './signature.js';

const OPS = { const: 'rt', move: 'rr', work: 'rt*', make: 'rt', func: 'rf*', held: 'rn', get: 'rrt', put: 'rtr', take: 'rrr', fill: 'rrr', read: 'rv', write: 'vr', call: 'rf+', send: 'rrt+', apply: 'rr+', ask: 'rt+', branch: 'rl', jump: 'l', ret: 'r', fail: 'r', wait: '', mix: 'rt*', nth: 'rrrt', tie: 'rtn+', sift: 'rrn', test: 'rt*', lacks: 'rrv' }, NUM = Object.fromEntries(Object.keys(OPS).map((k, i) => [k, i]));

/** Asks that have nothing to do with what is in something. Every translator has the same words for them. */
const TESTS = new Set(['is there', 'is missing', 'is', 'is not', '===', '!==', '!', 'typeof', 'is a', '!is there']);

/** What something in a library does to what it is called on (`0`) and with. Steps of a function with that many parameters. */
export const kinds = {
  /** Something new, with everything in it that it is given. */
  new: (n, t) => [['make', n, t], ['read', n + 1, t], ['put', n, '^', n + 1], ...range(n).flatMap((i) => [['work', n + 2, t], ['fill', n, n + 2, i]]), ['ret', n]],
  /** Something new with what was in those that it is given, such as a copy or a part. */
  copy: (n, t) => [['make', n, t], ['read', n + 1, t], ['put', n, '^', n + 1], ['work', n + 2, t, ...range(n)], ...range(n).flatMap((i) => [['take', n + 3, i, n + 2], ['fill', n, n + 2, n + 3]]), ['ret', n]],
  /** Gives back something that is in it. */
  look: (n, t) => [['work', n, t, ...range(n).slice(1)], ['take', n + 1, 0, n], ['ret', n + 1]],
  /** Something is put into it or taken out, and perhaps given back. */
  change: (n, t) => [['work', n, t, ...range(n).slice(1)], ['take', n + 1, 0, n], ...(n > 1 ? range(n).slice(1) : [n]).map((i) => ['fill', 0, n, i]), ['ret', n + 1]],
  /** Something is taken out as soon as there is something. */
  await: (n, t) => [['wait'], ...kinds.change(n, t)],
  /** Something is taken out, and perhaps given back. What says which one is not put into it. */
  drop: (n, t) => [['work', n, t, ...range(n).slice(1)], ['take', n + 1, 0, n], ['fill', 0, n, n], ['ret', n + 1]],
  /** Something is put into it, at a place that has nothing to do with what it is. */
  add: (n, t) => [['work', n, t, ...range(n).slice(1, -1)], ['fill', 0, n, n - 1], ['ret', n]],
  /** The same, and gives back the thing itself, to go on with. */
  chain: (n, t) => [...kinds.change(n, t).slice(0, -1), ['ret', 0]],
  /** Everything in others is put into it. */
  join: (n, t) => [['work', n, t, ...range(n).slice(1)], ...range(n).slice(1).flatMap((i) => [['take', n + 1, i, n], ['fill', 0, n, n + 1]]), ['ret', n]],
  /** Calls what it is given last with everything that is in it, where that is, and the thing itself, and puts what comes back into something new. */
  each: (n, t) => [['make', n, t], ['read', n + 1, t], ['put', n, '^', n + 1], ['work', n + 2, t], ['take', n + 3, 0, n + 2], ['test', n + 5, 'more', n + 3], ['branch', n + 5, 8], ['ret', n], ['apply', n + 4, n - 1, n + 3, n + 2, 0], ['fill', n, n + 2, n + 4], ['fill', n, n + 2, n + 3], ['ret', n]],
  /** Puts what is in it in an order, which the function that it is given last says. */
  order: (n, t) => [['work', n, t, ...range(n - 1).slice(1)], ['take', n + 1, 0, n], ['test', n + 9, 'more', n + 1], ['branch', n + 9, 5], ['ret', n], ['apply', n + 2, n - 1, n + 1, n + 1], ['fill', 0, n + 2, n + 1], ['ret', n]],
  /** The same, and gives back the thing itself, to go on with. */
  orders: (n, t) => kinds.order(n, t).map((s) => s[0] === 'ret' ? ['ret', 0] : s),
  /** Something new with what was in it, in an order that the function says which it is given last. */
  sorted: (n, t, _, own) => n < 2 ? [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t], ['take', n + 3, 0, n + 2], ['send', n + 4, n + 3, 'compareTo/1', n + 3], ['fill', n, n + 4, n + 3], ['ret', n]] : [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t], ['take', n + 3, 0, n + 2], ['test', n + 5, 'more', n + 3], ['branch', n + 5, 8], ['ret', n], ['apply', n + 4, n - 1, n + 3, n + 3], ['fill', n, n + 4, n + 3], ['ret', n]],
  /** Calls what it is given last with each name and what it stands for. */
  both: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 9, 'more', n + 1], ['branch', n + 9, 5], ['ret', 0], ['work', n, 'name', n + 1], ['apply', n + 2, n - 1, n, n + 1], ['fill', 0, n, n + 2], ['ret', n]],
  /** Calls what it is given last with pairs of each name and what it stands for, and puts what comes back into something new. */
  duo: (n, t, [, pair], own) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 9, 'more', n + 1], ['branch', n + 9, 5], ['ret', n], ['make', n + 2, pair], ['read', n + 3, pair], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['apply', n + 4, n - 1, n + 2], ['make', n + 5, own], ['read', n + 3, own], ['put', n + 5, '^', n + 3], ...[n + 1, n + 2, n + 4].map((x) => ['fill', n + 5, n, x]), ['ret', n + 5]],
  /** Begins with what it is given first, and goes on with what the function that it is given last makes of this and of everything that is in it. */
  fold: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['move', n + 2, n > 2 ? 1 : n + 1], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 6], ['ret', n + 2], ['apply', n + 2, n - 1, n + 2, n + 1], ['jump', 3]],
  /** Something new with lists of what is in it, as the function that it is given last says. */
  groups: (n, t, [list, , map], own, to = map) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 9, 'more', n + 1], ['branch', n + 9, 5], ['ret', n], ['make', n + 2, list], ['read', n + 3, list], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['apply', n + 4, n - 1, n + 1], ['make', n + 5, to], ['read', n + 3, to], ['put', n + 5, '^', n + 3], ['fill', n + 5, n + 4, n + 2], ['fill', n + 5, n, n + 4], ['ret', n + 5]],
  /** The same, when there are two. */
  parts: (n, t, kin) => kinds.groups(n, t, kin, t, kin[1]),
  /** Something new with what was in it, and with what it is given besides. */
  more: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t], ['take', n + 3, 0, n + 2], ['fill', n, n + 2, n + 3], ...range(n).slice(1).map((i) => ['fill', n, n + 2, i]), ['ret', n]],
  /** Something new with what is in those that are in those that it is given. */
  flat: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t, ...range(n)], ...range(n).flatMap((i) => [['take', n + 3, i, n + 2], ['fill', n, n + 2, n + 3], ['take', n + 4, n + 3, n + 2], ['fill', n, n + 2, n + 4]]), ['ret', n]],
  /** Puts in what it is given, or what the function that it is given last makes of this and of what is there. */
  merge: (n, t) => [['work', n, t, 1], ['take', n + 1, 0, n], ['move', n + 2, 2], ['branch', n + 1, 5], ['apply', n + 2, n - 1, n + 1, 2], ['fill', 0, n, 1], ['fill', 0, n, n + 2], ['ret', n + 2]],
  /** Gives back what is there, or what the function that it is given last makes. */
  or: (n, t) => [['work', n, t, ...range(n).slice(1, -1)], ['take', n + 1, 0, n], ['branch', n + 1, 4], ['apply', n + 1, n - 1], ['ret', n + 1]],
  /** Gives back the thing itself, or what the function that it is given last makes. */
  else: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['branch', n + 1, 5], ['apply', n + 2, n - 1], ['ret', n + 2], ['ret', 0]],
  /** Gives back what is there, or puts in what the function that it is given makes. */
  make: (n, t) => [['work', n, t, 1], ['take', n + 1, 0, n], ['branch', n + 1, n > 2 ? 7 : 6], ['apply', n + 2, n - 1, 1, n + 1], ...(n > 2 ? [['fill', 0, n, 1]] : []), ['fill', 0, n, n + 2], ['ret', n + 2], ['ret', n + 1]],
  /** Gives back something that is in it, or else what it is given last. */
  pick: (n, t) => [['work', n, t, ...range(n).slice(1)], ['take', n + 1, 0, n], ['branch', n + 1, 4], ['move', n + 1, n - 1], ['ret', n + 1]],
  /** Gives back what is there, or puts in what it is given last. */
  put: (n, t) => [['work', n, t, 1], ['take', n + 1, 0, n], ['branch', n + 1, 6], ['fill', 0, n, 1], ['fill', 0, n, n - 1], ['move', n + 1, n - 1], ['ret', n + 1]],
  /** What is in a map, without the names. */
  values: (n, t, [list]) => kinds.copy(n, list),
  /** Something new with the names that are in it, without what they stand for. */
  keys: (n, t, [list]) => [['work', n, t], ['take', n + 1, 0, n], ['work', n, 'name', n + 1], ['make', n + 2, list], ['read', n + 3, list], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n], ['fill', n + 2, n, n + 1], ['ret', n + 2]],
  /** Something new with pairs of what is in those that it is given. */
  pairs: (n, t, [list, pair]) => [['make', n, list], ['read', n + 1, list], ['put', n, '^', n + 1], ['work', n + 2, t], ['make', n + 3, pair], ['read', n + 1, pair], ['put', n + 3, '^', n + 1], ...range(n).flatMap((i) => [['take', n + 4, i, n + 2], ['fill', n + 3, n + 2, n + 4]]), ['fill', n, n + 2, n + 3], ['ret', n]],
  /** Something new that always has something in it, which the function that it is given makes. */
  filled: (n, t) => [['make', n, t], ['read', n + 1, t], ['put', n, '^', n + 1], ['work', n + 2, t], ['apply', n + 3, 0], ['fill', n, n + 2, n + 3], ...range(n).slice(1).flatMap((i) => [['take', n + 4, i, n + 2], ['fill', n, n + 2, n + 4]]), ['ret', n]],
  /** Something that was made from a text, as deep as it likes. */
  data: (n, t, _, own) => [['work', n + 2, 'from', ...range(n)], ['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['fill', n, n + 2, n + 2], ['fill', n, n + 2, n], ['ret', n]],
  /** How much is in it. */
  length: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['work', n, t, n + 1, ...range(n).slice(1)], ['ret', n]],
  /** How much is in a list, or in something that may be one. Whatever else has a name in it does not matter. */
  count: (n, t) => [['work', n, t], ['get', n + 1, 0, '[#'], ['work', n, t, n + 1, ...range(n).slice(1)], ['ret', n]],
  /** Everything that it is given is put into it. */
  adds: (n, t) => [['work', n, t], ...range(n).slice(1).map((i) => ['fill', 0, n, i]), ['take', n + 1, 0, n], ['work', n, t, n + 1], ['ret', n]],
  /** Something is put into it and taken out, which is given back in something new. */
  cut: (n, t, _, own) => [...kinds.change(n, t).slice(0, -1), ['make', n + 2, own], ['read', n + 3, own], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['ret', n + 2]],
  /** Something new with those that it is given, or what is in them. */
  concat: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t], ...range(n).flatMap((i) => [['take', n + 3, i, n + 2], ['fill', n, n + 2, n + 3], ...(i ? [['fill', n, n + 2, i]] : [])]), ['ret', n]],
  /** Something that depends on everything in it. */
  deep: (n, t) => [['work', n, t, ...range(n)], ['ret', n]],
  /** Gives back the one of which the function that it is given last says so. */
  find: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 5], ['ret', n], ['apply', n + 2, n - 1, n + 1, n, 0], ['branch', n + 2, 8], ['jump', 0], ['ret', n + 1]],
  /** Calls the function with everything that is in it, and puts what is in those that come back into something new. */
  every: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t], ['take', n + 3, 0, n + 2], ['test', n + 6, 'more', n + 3], ['branch', n + 6, 8], ['ret', n], ['apply', n + 4, n - 1, n + 3, n + 2, 0], ['take', n + 5, n + 4, n + 2], ['fill', n, n + 2, n + 5], ['fill', n, n + 2, n + 4], ['ret', n]],
  /** Goes on with what the function that it is given first makes of what it had and of everything that is in it. */
  reduce: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['move', n + 2, n > 2 ? 2 : n + 1], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 6], ['ret', n + 2], ['apply', n + 2, 1, n + 2, n + 1, n, 0], ['jump', 3]],
  /** Something new with the names that are in it, which can be anything. */
  names: (n, t, [list]) => [['work', n, t], ['take', n + 1, 0, n], ['make', n + 2, list], ['read', n + 3, list], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['ret', n + 2]],
  /** One name that is in it, and what it stands for. */
  duple: (n, t, [, pair]) => [['work', n, t], ['take', n + 1, 0, n], ['make', n + 2, pair], ['read', n + 3, pair], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['ret', n + 2]],
  /** Everything in others is put into the first, which is given back. */
  assign: (n, t) => [...kinds.join(n, t).slice(0, -1), ['ret', 0]],
  /** Something that is there later: what it is given, or what that is later. */
  later: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['get', n + 2, 0, 'value'], ['branch', n + 2, 6], ['lacks', n + 2, 0, own], ['put', n, 'value', n + 2], ['get', n + 3, 0, 'error'], ['put', n, 'error', n + 3], ['ret', n]],
  /** What somebody elsewhere answers: it is there later, or it fails. */
  answer: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['put', n, 'value', 0], ['put', n, 'error', 1], ['ret', n]],
  failed: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['put', n, 'error', 0], ['ret', n]],
  /** What it is now that it is there. */
  now: (n, t, _, own) => [['get', n, 0, 'value'], ['branch', n, 3], ['lacks', n, 0, own], ['get', n + 1, 0, 'error'], ['branch', n + 1, 6], ['ret', n], ['fail', n + 1]],
  /** When it is there, goes on with what the function makes of it, and if it has failed, with what the second one makes of that. */
  then: (n, t, _, own) => [['wait'], ['get', n, 0, 'value'], ['branch', n, 4], ['lacks', n, 0, own], ['make', n + 1, own], ['read', n + 2, own], ['put', n + 1, '^', n + 2], ['get', n + 3, 0, 'error'], ['branch', n + 3, 15], ['apply', n + 4, 1, n], ['get', n + 5, n + 4, 'value'], ['branch', n + 5, 13], ['lacks', n + 5, n + 4, own], ['put', n + 1, 'value', n + 5], ['ret', n + 1],
    ...(n > 2 ? [['apply', n + 4, 2, n + 3], ['get', n + 5, n + 4, 'value'], ['branch', n + 5, 19], ['lacks', n + 5, n + 4, own], ['put', n + 1, 'value', n + 5]] : [['put', n + 1, 'error', n + 3]]), ['ret', n + 1]],
  catch: (n, t, _, own) => [['wait'], ['get', n + 3, 0, 'error'], ['branch', n + 3, 4], ['ret', 0], ['make', n + 1, own], ['read', n + 2, own], ['put', n + 1, '^', n + 2], ['apply', n + 4, 1, n + 3], ['get', n + 5, n + 4, 'value'], ['branch', n + 5, 11], ['lacks', n + 5, n + 4, own], ['put', n + 1, 'value', n + 5], ['ret', n + 1]],
  finally: (n) => [['wait'], ['apply', n, 1], ['ret', 0]],
  /** When all of them are there. */
  all: (n, t, [list], own) => [['wait'], ['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['make', n + 2, list], ['read', n + 1, list], ['put', n + 2, '^', n + 1], ['work', n + 3, t], ['take', n + 4, 0, n + 3], ['get', n + 5, n + 4, 'value'], ['branch', n + 5, 12], ['lacks', n + 5, n + 4, own], ['fill', n + 2, n + 3, n + 5], ['get', n + 5, n + 4, 'error'], ['put', n, 'error', n + 5], ['put', n, 'value', n + 2], ['ret', n]],
  /** What is in it becomes what the function that it is given last makes of it. */
  redo: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 5], ['ret', n], ['apply', n + 2, n - 1, n + 1, 0], ['fill', 0, n, n + 2], ['ret', n]],
  /** The same for one thing, of which it can give back what it was or what it is now. */
  renew: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['apply', n + 2, n - 1, n + 1, 0], ['fill', 0, n, n + 2], ['mix', n + 3, 'of', n + 1, n + 2], ['ret', n + 3]],
  /** The same with a name for everything that is in it. */
  redos: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 5], ['ret', n], ['apply', n + 2, n - 1, n, n + 1], ['fill', 0, n, n + 2], ['ret', n]],
  /** What the function that it is given last says is taken out. */
  weed: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 5], ['ret', n], ['apply', n + 2, n - 1, n + 1, 0], ['work', n + 3, t, n + 2], ['fill', 0, n + 3, n + 3], ['ret', n + 3]],
  /** Everything in it says itself what comes first. */
  ranks: (n, t) => [['work', n, t, ...range(n).slice(1)], ['take', n + 1, 0, n], ['send', n + 2, n + 1, 'compareTo/1', n + 1], ['fill', 0, n + 2, n + 1], ['ret', n + 1]],
  /** Something that only has an answer to some things. What it does with the others is done by what it is given. */
  partly: (n, t) => [['work', n, t], ['move', n, 0], ['send', n + 1, 0, 'applyOrElse/2', 1, n], ['ret', n + 1]],
  /** Whether two are the same, as the first one says. */
  equal: (n) => [['send', n, 0, 'equals/1', 1], ['ret', n]],
  /** The one that comes first or last, as a function says, or as they say themselves. */
  best: (n, t) => [['work', n, t], ['take', n + 1, 0, n], n > 1 ? ['apply', n + 2, n - 1, n + 1, n + 1] : ['send', n + 2, n + 1, 'compareTo/1', n + 1], ['work', n, t, n + 2], ['take', n + 1, 0, n], ['ret', n + 1]],
  /** A text with everything that is in it, or whatever else everything in it says of itself. */
  tell: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['send', n + 2, n + 1, t.slice(t.lastIndexOf('.') + 1)], ['work', n, t, n + 1, n + 2, ...range(n).slice(1)], ['ret', n]],
  /** Whether what is in it is the same as something else, or as what is in that. */
  alike: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['take', n + 2, 1, n], ['send', n + 3, n + 1, 'equals/1', n + 2], ['work', n, t, n + 1, n + 2, n + 3, 1], ['ret', n]],
  /** Pairs that are still part of it: what is put into one is put into it. */
  links: (n, t, [list, pair]) => [...kinds.pairs(n, t, [list, pair]).slice(0, -1), ['put', n + 3, '.of', 0], ['ret', n]],
  through: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['fill', 0, n, 1], ['get', n + 2, 0, '.of'], ['test', n + 3, 'more', n + 2], ['branch', n + 3, 7], ['ret', n + 1], ['fill', n + 2, n, 1], ['ret', n + 1]],
  /** What is there, or nothing, becomes what the function that it is given last makes of it. */
  rework: (n, t) => [['work', n, t, 1], ['take', n + 1, 0, n], ['apply', n + 2, n - 1, 1, n + 1], ['fill', 0, n, 1], ['fill', 0, n, n + 2], ['ret', n + 2]],
  /** What is in it becomes what the function that it is given last makes of this and of what it is given first. */
  merges: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['apply', n + 2, n - 1, n + 1, 1], ['fill', 0, n, n + 2], ['mix', n + 3, 'of', n + 1, n + 2], ['ret', n + 3]],
  /** Calls the one function with what is in it, or the other one if nothing is. */
  eithers: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 6], ['apply', n + 2, 2], ['ret', n], ['apply', n + 2, 1, n + 1], ['ret', n]],
  /** Everything that is in it is taken out and put into another. */
  drains: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['fill', 1, n, n + 1], ['fill', 0, n, n], ['work', n, t, n + 1], ['ret', n]],
  /**
   * Whatever something in a library does that has nothing to do with the world outside, when nobody has written down more about it. It can call everything that it is given with everything that it
   * has, as often as it likes and with what came back, ask everything what it says of itself, go on when something fails, put everything into everything, and give back any of it or something new.
   */
  any: (n, t, _, own) => {
    const [r, c, w, all, x, y, m] = range(7).map((i) => n + i), loop = 5, calls = [...range(n).map((i) => ['apply', y, i, all, all, all]), ['send', y, all, 'toString/0'], ['send', y, all, 'hashCode/0'], ['send', y, all, 'equals/1', all], ['send', y, all, 'compareTo/1', all]].flatMap((s) => [s, ['mix', all, t, all, y]]);
    const code = [['make', r, own], ['read', c, own], ['put', r, '^', c], ['work', w, t, ...range(n)], ['mix', all, t, ...range(n)], ['take', x, all, w], ['mix', all, t, all, x], ...calls, ...range(n).map((i) => ['fill', i, w, all]), ['fill', r, w, all]], end = code.length;
    code.push(['test', m, 'more', all], ['branch', m, loop], ['mix', m, t, r, all], ['ret', m], ['mix', all, t, all, y], ['jump', end - n - 1]); code.tries = [[loop + 2, loop + 2 + calls.length, end + 4, y]]; return code;
  },
  /** Something new with a part of it: from where and to where is what it is given. */
  span: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t, ...range(n).slice(1)], ['take', n + 3, 0, n + 2], ['fill', n, n + 2, n + 3], ['ret', n]],
  /** Everything that is in it is put into another too, which comes back, or something new does. */
  into: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t], ['take', n + 3, 0, n + 2], ['fill', n, n + 2, n + 3], ['fill', 1, n + 2, n + 3], ['mix', n + 4, 'of', n, 1], ['ret', n + 4]],
  /** What can be said of it and of what is in the other. */
  among: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['take', n + 2, 1, n], ['work', n, t, n + 1, n + 2], ['ret', n]],
  /** Puts in what comes last, which also comes back. */
  push: (n, t) => [['work', n, t, ...range(n).slice(1, -1)], ['fill', 0, n, n - 1], ['ret', n - 1]],
  /** Takes one out, with its name. */
  pluck: (n, t, [, pair]) => [...kinds.duple(n, t, [, pair]).slice(0, -1), ['fill', 0, n, n], ['ret', n + 2]],
  /** A text with what everything in it says of itself. */
  shows: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['send', n + 2, n + 1, 'toString/0'], ['work', n, t, n + 1, n + 2, ...range(n).slice(1)], ['ret', n]],
  /** Gives back the same. */
  same: (n) => [['ret', 0]],
  /** Calls what it is given last with everything that is in it, and gives back the thing itself. */
  walk: (n, t) => [['work', n, t, ...range(n - 1).slice(1)], ['take', n + 1, 0, n], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 5], ['ret', 0], ['apply', n + 2, n - 1, n + 1, n], ['jump', 0]],
  /** The same, with something that goes along, and is given back. */
  beside: (n, t) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 5], ['ret', 1], ['apply', n + 2, n - 1, n + 1, 1], ['jump', 0]],
  besides: (n, t, [, pair]) => [['work', n, t], ['take', n + 1, 0, n], ['test', n + 9, 'more', n + 1], ['branch', n + 9, 5], ['ret', 1], ['make', n + 2, pair], ['read', n + 3, pair], ['put', n + 2, '^', n + 3], ['fill', n + 2, n, n + 1], ['apply', n + 4, n - 1, n + 2, 1], ['jump', 0]],
  /** What comes together of what the function that it is given last says of everything that is in it. */
  tally: (n, t) => [['mix', n, t, ...range(n - 1).slice(1)], ['work', n + 4, t], ['take', n + 1, 0, n + 4], ['test', n + 3, 'more', n + 1], ['branch', n + 3, 6], ['ret', n], ['apply', n + 2, n - 1, n + 1, n + 4], ['mix', n, t, n, n + 2], ['jump', 1]],
  /** A new text that depends on everything that it is given, and that can be changed by itself. */
  says: (n, t, _, own) => [['make', n, own], ['read', n + 1, own], ['put', n, '^', n + 1], ['work', n + 2, t, ...range(n)], ['mix', n + 3, 'text', n, n + 2], ['ret', n + 3]],
  /** A map with everything that is in it as a name. */
  counted: (n, t, [, , map]) => [['make', n, map], ['read', n + 1, map], ['put', n, '^', n + 1], ['work', n + 2, t], ['take', n + 3, 0, n + 2], ['fill', n, n + 3, n + 3], ['ret', n]],
  /** A map of pairs, and one of those that the function that it is given last makes. */
  mapped: (n, t, [, , map]) => kinds.flat(n, t, null, map),
  maps: (n, t, [, , map]) => [['make', n, map], ['read', n + 1, map], ['put', n, '^', n + 1], ['work', n + 2, t], ['take', n + 3, 0, n + 2], ['test', n + 6, 'more', n + 3], ['branch', n + 6, 8], ['ret', n], ['apply', n + 4, n - 1, n + 3, n + 2], ['take', n + 5, n + 4, n + 2], ['fill', n, n + 5, n + 5], ['jump', 3]],
  /** Something outside does it, which has this name among the asks. */
  asks: (n, t) => [['ask', n, t, ...range(n)], ['ret', n]],
  /** One of those that it is given. */
  either: (n, t) => [['mix', n, t, ...range(n)], ['ret', n]],
};
/**
 * In something that is kept in an order, whoever comes in, or is looked for, is compared with the others, in the way that the thing itself has in `.order`, or as they say themselves. What comes of
 * that belongs to what is in it when something is put there, and otherwise only to the answer.
 */
const ranked = (code, n, inside) => {
  const [a, r, x] = [n + 20, n + 21, n + 22], puts = code.some((s) => /^(fill|put)$/.test(s[0]) && s[1] === 0), first = [inside ? ['take', x, 1, 1] : ['move', x, 1], ['get', a, 0, '.order'], ['branch', a, 5], ['send', r, x, 'compareTo/1', x], ['jump', 6], ['apply', r, a, x, x], ...(puts ? [['fill', 0, r, r]] : [])], k = first.length;
  return [...first, ...code.map((s) => s[0] === 'branch' ? [s[0], s[1], s[2] + k] : s[0] === 'jump' ? [s[0], s[1] + k] : s[0] === 'work' && !puts ? [...s, r] : s)];
};
const range = (n) => Array.from({ length: n }, (_, i) => i);

const nth = (s) => s[0] === 'take' ? ['nth', ...s.slice(1), '[#'] : s;
/** In something that can be a view of something else, such as the names of a map: what is made here knows of whom, and what is put in here is put in there as well. */
const seen = (c, n) => {
  const r = c.at(-1)[1], top = Math.max(n, ...c.filter((s) => !/^(branch|jump)$/.test(s[0])).map((s) => s[1])) + 1; if (c.some((s) => s[0] === 'make' && s[1] === r)) return [...c.slice(0, -1), ['put', r, '.of', 0], c.at(-1)];
  const first = [['get', top, 0, '.of'], ['get', top + 1, top, '.of'], ['mix', top + 2, 'of', 0, top, top + 1]], k = first.length; return [...first, ...c.map((s) => s[0] === 'jump' ? ['jump', s[1] + k] : s[0] === 'branch' ? ['branch', s[1], s[2] + k] : s[0] === 'fill' && s[1] === 0 ? ['fill', top + 2, ...s.slice(2)] : s)];
};
/** What comes back is in something new. */
const boxed = (c, n, own) => {
  const top = Math.max(n, ...c.filter((s) => !/^(branch|jump)$/.test(s[0])).map((s) => s[1])) + 1, more = [];
  const out = c.map((s) => { if (s[0] !== 'ret') return s; const at = c.length + more.length; more.push(['make', top, own], ['read', top + 1, own], ['put', top, '^', top + 1], ['fill', top, top + 1, s[1]], ['ret', top]); return ['jump', at]; }); return [...out, ...more];
};
/** The steps of a kind. After its name, `#` says that what is gone through is a list, of which only the numbered places count, `&` that it can be a view, `+` that what comes back is in something new that can hold one, `^` that it is kept in an order, and `=` that the thing itself comes back. */
export const like = (kind, ...l) => { if (kind[0] === '(') return steps(kind, l[0], l[1]); const k = kind.replace(/[#^&+=]/g, ''); if (!kinds[k]) throw new Error('midair: no kind ' + k); let c = kind.endsWith('^') ? ranked(kinds[k](...l), l[0], /^(join|copy|among)$/.test(k)) : kinds[k](...l); if (kind.includes('=')) c = c.map((s) => s[0] === 'ret' ? ['ret', 0] : s); if (kind.includes('+')) c = boxed(c, l[0], l[2][3] ?? l[3]); if (kind.includes('&')) c = seen(c, l[0]); return kind.includes('#') ? c.map(nth) : c; };
/** Whether a kind calls a function that it is given. */
export const calls = (kind, n) => like(kind, n, 't.m', ['list', 'list', 'map'], 'list').some((s) => s[0] === 'apply' || s[0] === 'send' && s[2] === 0);
/** The kind of a method in a table, with what is said of the whole class. */
export const kindOf = (methods, numbered, what) => { const [kind, n = 1] = what.split('/'); if (kind[0] === '(') return [kind, +n]; return [numbered ? kind + '#' : methods['(ranked)'] && +n > 1 && !/^(each|both|redo|weed|deep|alike|into|order|sorted)/.test(kind) ? kind + '^' : kind, +n]; };

/** @param {{roles?: string[], fns: any[], vars?: any[], asks?: Record<string, any>, classes?: Record<string, Record<string, string>>, entry?: string[], parts?: any[]}} p one process, or `parts` with one for each. A step in one of them can name a variable of another: `role:name`. */
export function link(p, { app, build }) {
  const texts = [], at = new Map(), text = (t) => { t = String(t); let i = at.get(t); if (i === undefined) { i = texts.length; texts.push(t); at.set(t, i); } return i; }; text('');
  const parts = (p.parts ?? [p]).map(whole), roles = parts.map((x) => x.role), list = [], vs = [], asks = []; let fs = 0, gs = 0; for (const x of parts) { x.fs = fs; x.gs = gs; fs += x.fns.length; gs += x.vars.length; }
  const missing = (what, n) => { throw new Error(`midair: no ${what} ${n}`); };
  for (const [r, x] of parts.entries()) {
    const far = (n) => { const o = parts.find((y) => n.startsWith(y.role + ':')), i = o?.varAt.get(n.slice(o.role.length + 1)); return i === undefined ? missing('variable', n) : o.gs + i; };
    const v = (n) => x.varAt.has(n) ? x.gs + x.varAt.get(n) : far(n), f = (n) => x.fnAt.has(n) ? x.fs + x.fnAt.get(n) : missing('function', n);
    const step = (s) => { if (s[0] === 'lacks') return [NUM.sift, s[1], s[2], 4 + v(s[3])]; // it is not of this class
      if (s[0] === 'work' && TESTS.has(s[2])) s = ['test', ...s.slice(1)]; const form = OPS[s[0]]; if (form === undefined) missing('step', s[0]); const out = [NUM[s[0]]]; let k = 1; for (const c of form) { if (c === '*') while (k < s.length) out.push(s[k++]); else if (c === '+') while (k < s.length) { const a = s[k++]; out.push(Array.isArray(a) ? [text(a[0]), a[1]] : a); } else { const x = s[k++]; out.push(c === 't' ? text(x) : c === 'f' ? f(x) : c === 'v' ? v(x) : x); } } return out; };
    for (const y of x.fns) list.push([text(y.name), r, y.params, (y.root ? 1 : 0) + (y.start ? 2 : 0) + (y.this ? 4 : 0) + (y.endless ? 8 : 0) + (y.quiet ? 16 : 0) + (y.typed ? 32 : 0) + (y.foreign ? 64 : 0) + (y.asked ? 128 : 0) + (y.strict ? 256 : 0), (y.names ?? []).map(text), y.code.map(step), y.tries ?? [], (y.copies ?? []).map(([i, g, h]) => [i, f(g), f(h)])]);
    for (const [n, a] of Object.entries(x.asks)) asks.push([text(n), (a.looks ? 1 : 0) + (a.calm || /later/.test(a.gives ?? '') ? 2 : 0) + (a.plain ? 4 : 0) + (a.timer ? 8 : 0) + (a.there ? 16 : 0) + (a.later ? 32 : 0) + (a.shown ? 64 : 0) + (a.mine ? 128 : 0), (a.reads ?? []).map(text), (a.writes ?? []).map(text), r]);
    for (const y of x.vars) vs.push([text(y.name), r, text(y.form ?? '')]);
  }
  return [1, app, build, roles, texts, list, vs, asks];
}
/** One process, with everything from the library that it uses. */
function whole(p) {
  const fns = [...p.fns], vars = [...p.vars ?? []], fnAt = new Map(fns.map((f, i) => [f.name, i])), varAt = new Map(vars.map((v, i) => [v.name, i]));
  const made = new Set(['new', 'copy', 'each']), kin = (own) => p.kin?.[own] ?? ['list', p.classes?.pair ? 'pair' : 'list', 'map', ...p.classes?.one ? ['one'] : []];
  const quiet = (kind) => kind.endsWith('^') || kind === 'any' || kind[0] === '(';
  const shared = new Map(), able = new Map(); // what there is to copy
  const lib = (kind, name, n, names) => { const id = `${name}/${kind}/${n}`; if (!fnAt.has(id)) { fnAt.set(id, fns.length); shared.set(id, name); const code = like(kind, n, made.has(kind.replace(/[#^&+=]/g, '')) ? name.split('.')[0] : name, kin(name.split('.')[0]), name.split('.')[0]); fns.push({ name: id, quiet: true, asked: name.includes('.('), typed: !!p.typed || quiet(kind), params: n, ...names ? { names } : {}, code, tries: code.tries ?? [] }); } return id; };
  const said = new Set(fns.flatMap((x) => x.code.filter((s) => s[0] === 'send').map((s) => s[3])));
  // Classes of the library: what can be called on something that it made. Each is an object that is there from the beginning.
  for (const [name, methods] of Object.entries(p.classes ?? {})) { vars.push({ name }); varAt.set(name, vars.length - 1); const code = [['make', 0, 'class']]; if (methods['(items)']) code.push(['put', 0, '(items)', 0]); for (const [m, what] of Object.entries(methods['(as)'] ? { ...p.classes[methods['(as)']], ...methods } : methods)) { if (!said.has(m) || m[0] === '(' && m !== '(next)') continue; const [kind, n] = kindOf(methods, p.numbered?.includes(name), what), id = lib(kind, `${name}.${m}`, n, /.&$/.test(m) ? [...range(n - 1).map(String), '&'] : undefined); if (!able.has(m)) able.set(m, []); able.get(m).push([name, id]); code.push(['func', 1, id], ['put', 0, m, 1]); } code.push(['write', name, 0], ['ret', 0]); fnAt.set(name + '/start', fns.length); fns.push({ name: name + '/start', params: 0, start: true, quiet: true, code }); }
  // What is known of an answer: that it comes `later`, that it is a `text` or any other plain value, or `data`, of which nothing can be called. What comes later does not fail at once, but then. What a method of the program itself gives back is left alone.
  const gives = p.asks ?? {}, answered = (s, free) => {
    const g = s[0] === 'ask' || s[0] === 'send' ? gives[s[s[0] === 'ask' ? 2 : 3]]?.gives : null; if (!g) return [s]; const d = s[1], what = `(${s[s[0] === 'ask' ? 2 : 3]})`, [a, b, c, e] = range(4).map((i) => free + i), out = s[0] === 'send' ? [s, ['sift', a, d, 2]] : [[s[0], a, ...s.slice(2)]]; let r = a;
    if (/text/.test(g)) { out.push(['work', b, 'what it says', r]); r = b; } if (/data/.test(g)) { out.push(['lib', b, 'data', 'data.' + what, r, a]); r = b; } if (/later/.test(g)) { out.push(['lib', c, 'answer', 'promise.' + what, r, a]); r = c; }
    return s[0] === 'ask' ? [...out, ['move', d, r]] : [...out, ['sift', e, d, 3], ['move', d, e], ['test', e, 'from outside', a], ['branch', e, 'over'], ['move', d, r]];
  };
  for (const [i, f] of fns.entries()) if (f.code.some((s) => s[0] === 'lib' || (s[0] === 'ask' || s[0] === 'send') && gives[s[s[0] === 'ask' ? 2 : 3]]?.gives)) fns[i] = placed(f, (kind, name, n) => like(kind, n, name, kin(name.split('.')[0]), name.split('.')[0]), lib, made, answered);
  // Each place where something of a library is called has a copy of it for itself, such as each `map` of a list. So what goes through one has nothing to do with what goes through another.
  const own = (from, what, used) => { const g = fns[fnAt.get(from)], k = (used.get(what) ?? 0) + 1, id = `${what}${k > 1 ? '+' + k : ''}`; used.set(what, k); fnAt.set(id, fns.length); fns.push({ ...g, name: id }); return id; };
  for (const [i, f] of [...fns.entries()]) { if (f.quiet) continue; const copies = [], used = new Map(), code = f.code.map((s, at) => {
    if (s[0] === 'call' && shared.has(s[2])) return ['call', s[1], own(s[2], `${f.name}.~${shared.get(s[2])}`, used), ...s.slice(3)];
    if (s[0] === 'send') for (const [c, id] of able.get(s[3]) ?? []) copies.push([at, id, own(id, `${f.name}.~${c}.${s[3]}`, used)]); return s;
  }); fns[i] = { ...f, code, copies }; }
  return { role: p.role ?? p.roles?.[0] ?? 'server', fns, vars, fnAt, varAt, asks: p.asks ?? {} };
}
/** Changes the registers of a step. */
const moved = (s, r) => { const form = OPS[s[0]]; return s.map((x, k) => { if (!k) return x; const c = form[k - 1] ?? form.at(-1); return c === 'r' || c === '*' ? r(x) : c === '+' ? Array.isArray(x) ? [x[0], r(x[1])] : r(x) : x; }); };
/**
 * What only looks at something or puts something in is done where it is asked for, so that two that do the same have nothing to do with each other. Everything else of the library is a function that is
 * called.
 */
function placed(f, steps, lib, made, answered) {
  let n = f.params; const see = (x) => { n = Math.max(n, x + 1); return x; }; for (const s of f.code) if (s[0] === 'lib') [s[1], ...s.slice(4)].forEach(see); else moved(s, see); for (const t of f.tries ?? []) see(t[3]);
  // The registers after those of the function are used again by the next one: what comes out is moved away at once.
  const code = [], at = [], own = new Set(), free = n + 4, put = (s) => {
    if (s[0] !== 'lib') { const q = [...s]; code.push(q); return q; }
    const [, d, kind, name, ...args] = s, body = made.has(kind.replace(/[#^&+=]/g, '')) ? null : kind[0] === '(' ? null : steps(kind, name, args.length); if (!body || body.at(-1)[0] !== 'ret' || body.slice(0, -1).some((q) => /^(make|branch|jump|apply|wait|fail|ret)$/.test(q[0]))) { code.push(['call', d, lib(kind, name, args.length), ...args]); return; }
    const r = (x) => x < args.length ? args[x] : free + x - args.length; for (const q of body.slice(0, -1)) code.push(moved(q, r)); code.push(['move', d, r(body.at(-1)[1])]);
  };
  for (const s of f.code) { at.push(code.length); const l = answered(s, n); if (l.length === 1) { const q = put(s); if (q) own.add(q); } else { const over = []; for (const x of l) { const q = put(x); if (x[0] === 'branch') over.push(q); } for (const q of over) q[2] = code.length; } }
  at.push(code.length); for (const s of own) if (s[0] === 'jump') s[1] = at[s[1]]; else if (s[0] === 'branch') s[2] = at[s[2]];
  return { ...f, code, tries: (f.tries ?? []).map(([a, b, c, r]) => [at[a], at[b], at[c], r]) };
}
