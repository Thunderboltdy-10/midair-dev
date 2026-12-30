// Where does a piece of data go to, and where does it come from? Data that is saved outlives the
// program that wrote it, so a later version has to know in which form it was written.
import ts from 'typescript';

const K = ts.SyntaxKind, F = ts.TypeFlags;
const wrapper = (e) => ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e) || ts.isAwaitExpression(e);
export const bare = (e) => { while (e && wrapper(e)) e = e.expression; return e; };
export const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isAccessor(n);
const PACKAGES = /^(pg|pg-promise|postgres|mysql2?|better-sqlite3|sqlite3?|redis|@redis\/.*|ioredis|mongodb|@prisma\/client|\.prisma|knex|kysely|level|lmdb|keyv|@keyv\/.*|conf|configstore|electron-store|lowdb|idb|idb-keyval|localforage|dexie|bullmq|bull|amqplib|kafkajs|@aws-sdk\/.*|@azure\/.*|@google-cloud\/.*|@supabase\/.*|@libsql\/.*|@neondatabase\/.*|@vercel\/(kv|postgres|blob)|@upstash\/.*)$/;
// The world outside: whoever is there does not change when this program does.
const CLIENT = /^(axios|got|ky|node-fetch|undici|undici-types|superagent|needle|request|cross-fetch|ofetch|wretch)$/;
const SERVER = /^(express|express-serve-static-core|body-parser|fastify|koa|koa-bodyparser|@koa\/.*|hono|@hono\/.*|next|polka|restify|@hapi\/hapi|h3|elysia|itty-router|@nestjs\/common)$/;
const SERVICE = /^(stripe|@stripe\/.*|@paypal\/.*|braintree|square|@adyen\/.*|@mollie\/.*|plaid|razorpay|twilio|@sendgrid\/.*|nodemailer|resend|postmark|mailgun\.js|@mailchimp\/.*|openai|@anthropic-ai\/sdk|@slack\/.*|discord\.js|@octokit\/.*|googleapis|@googlemaps\/.*|algoliasearch|@algolia\/.*|posthog-node|@segment\/.*|@shopify\/.*|@hubspot\/.*|ws|socket\.io|socket\.io-client|web-push|firebase|@firebase\/.*)$/;
export const WEB = 'the web', REQUESTS = 'requests', HOME = 'own server';
const LOCAL = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[|[^.]+(:\d+)?$|.*\.(local|internal|localhost|test)(:\d+)?$)/;
const PASS = /^(json|text|formData|clone|split|trim\w*|slice|substring|substr|replace\w*|toString|toLowerCase|toUpperCase|at|find|findLast|filter|sort|toSorted|reverse|toReversed|concat|join|flat|values|entries|padStart|padEnd|normalize|match|pop|shift|charAt|then|catch|finally|valueOf|next|toArray|get)$/;
const PARSE = /^(Number|String|Boolean|BigInt|parseFloat|parseInt|Number\.parse(Float|Int)|Buffer\.from|Array\.from|Object\.(values|entries|assign|fromEntries)|structuredClone|Promise\.(all|resolve)|decodeURIComponent|encodeURIComponent)$/;

export class Store {
  /**
   * @param more names of other packages that save data ("stores" in midair.json)
   * @param out  `own`: nobody shares this program's history, so everyone outside is a stranger.
   *             `services`: names from midair.json; `told`: answers, { 'api.pay.com': 'service' }
   */
  constructor(ad, more = [], { own = true, services = [], told = {} } = {}) { Object.assign(this, { ad, c: ad.checker, more: new Set(more), own, told, named: new Set(services), services: new Set(), known: new Map(), froms: new Map(), all: false, used: null, sites: null }); }
  /** Somebody outside. Programs that share a history understand each other, so then only strangers count. */
  #outside(m, sure = false) {
    if (this.all) return m; const yes = this.own || sure || this.named.has(m) || this.told[m] === 'service'; if (yes) this.services.add(m); return yes ? m : null;
  }
  /** Whom this data goes to or comes from, even if they share the history. */
  whom(f) { this.all = true; const was = this.known; this.known = new Map(); try { return this.settle(f()); } finally { this.all = false; this.known = was; } }
  stranger(m) { return !!m && m !== '?' && m !== 'mixed' && m !== HOME && m !== REQUESTS && m.includes('.') && !LOCAL.test(m) && !/\s/.test(m); }

  // ---- looking things up ---------------------------------------------------------------

  sig(n) { return this.c.getResolvedSignature(n)?.declaration; }
  mine(d) { return !!d && this.ad.modOf.has(d.getSourceFile()); }
  callee(n) { const d = this.sig(n); return d && isFn(d) && d.body && this.mine(d) ? d : null; }
  std(d) { return !!d && this.ad.program.isSourceFileDefaultLibrary(d.getSourceFile()); }
  name(call) { const e = bare(call.expression); return ts.isPropertyAccessExpression(e) ? `${ts.isIdentifier(bare(e.expression)) ? bare(e.expression).text : '…'}.${e.name.text}` : e.getText().slice(0, 40); }
  each(f, kind = 'all') { for (const m of this.ad.mods) for (const n of this.ad.nodes(m)[kind]) f(n); }
  #index() {
    this.used = new Map(); this.sites = new Map(); const put = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
    this.each((n) => {
      if (n.kind === K.Identifier) { const s = this.ad.real(this.ad.sym(n)); if (s) put(this.used, s, n); }
      else if (n.kind === K.PropertyAccessExpression) { const s = this.c.getSymbolAtLocation(n.name); if (s) put(this.used, s, n); }
      else if (n.kind === K.CallExpression || n.kind === K.NewExpression) { const f = this.callee(n); if (f) put(this.sites, f, n); }
    }, 'expr');
  }
  /** Every use of a variable or a field. */
  uses(s) { if (!this.used) this.#index(); return this.used.get(s) ?? []; }
  calls(f) { if (!this.sites) this.#index(); return this.sites.get(f) ?? []; }
  place(d) { return this.#place(d); }
  #place(d) { // the package or part of the platform a declaration belongs to
    if (!d || this.mine(d)) return null; const file = d.getSourceFile().fileName, owner = d.parent && ts.isInterfaceDeclaration(d.parent) ? d.parent.name.text : d.parent && ts.isClassDeclaration(d.parent) ? d.parent.name?.text ?? '' : '';
    if (this.std(d)) return /^Storage$/.test(owner) ? 'browser storage' : /^IDB/.test(owner) ? 'indexedDB' : null;
    const node = file.match(/\/node_modules\/@types\/node\/(.+)\.d\.ts$/)?.[1];
    if (node === 'http' || node === 'https' || node === 'http2') return this.#outside(/^(IncomingMessage|ServerResponse|OutgoingMessage|Http2Server.*)$/.test(owner) ? REQUESTS : 'node:http');
    if (node) return /^fs(\/|$)/.test(node) ? 'node:fs' : node === 'sqlite' ? 'node:sqlite' : null;
    const p = file.match(/.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]?.replace(/^@types\/(.+?)__(.+)$/, '@$1/$2').replace(/^@types\//, ''); if (!p) return null;
    return PACKAGES.test(p) || this.more.has(p) ? p : SERVICE.test(p) || this.named.has(p) ? this.#outside(p, true) : SERVER.test(p) ? this.#outside(REQUESTS) : CLIENT.test(p) ? this.#outside(WEB) : null;
  }

  // ---- addresses ---------------------------------------------------------------------------

  /** As much of a text as the code shows. '…' stands for the rest, `$NAME$` for a setting. */
  #words(e, depth = 0) {
    e = bare(e); if (!e || depth > 10) return '…'; const go = (x) => this.#words(x, depth + 1);
    if (ts.isStringLiteralLike(e)) return e.text; if (ts.isTemplateExpression(e)) return e.head.text + e.templateSpans.map((s) => go(s.expression) + s.literal.text).join('');
    if (ts.isBinaryExpression(e)) { if (e.operatorToken.kind === K.PlusToken) return go(e.left) + go(e.right); if ([K.BarBarToken, K.QuestionQuestionToken].includes(e.operatorToken.kind)) { const l = go(e.left); return l[0] === '…' ? go(e.right) : l; } return '…'; }
    if (ts.isNewExpression(e) || ts.isCallExpression(e)) {
      const nm = this.name(e), a = e.arguments ?? []; if (/^(URL|Request)$/.test(nm)) { const x = a[0] ? go(a[0]) : '…'; return /^\w+:\/\//.test(x) || !a[1] || nm === 'Request' ? x : go(a[1]) + x; } if (nm === 'String') return a[0] ? go(a[0]) : '…';
      const f = this.callee(e); if (f) { const r = this.returns(f); return r.length === 1 ? go(r[0]) : '…'; } const x = bare(e.expression); return ts.isPropertyAccessExpression(x) && /^(toString|replace|trim|concat)$/.test(x.name.text) ? go(x.expression) : '…';
    }
    if (ts.isPropertyAccessExpression(e)) { if (/^(process|import\.meta|Bun|Deno)\.env$/.test(e.expression.getText())) return `$${e.name.text}$`; const d = this.c.getSymbolAtLocation(e.name)?.valueDeclaration; if (d && this.mine(d)) { if (ts.isPropertyAssignment(d) || ts.isPropertyDeclaration(d)) return d.initializer ? go(d.initializer) : '…'; if (ts.isShorthandPropertyAssignment(d)) return go(d.name); } return '…'; }
    if (ts.isIdentifier(e)) {
      const s = this.ad.real(this.ad.sym(e)), d = s?.valueDeclaration; if (!d || !this.mine(d)) return '…';
      if (ts.isVariableDeclaration(d) && d.initializer && ts.isIdentifier(d.name)) return go(d.initializer);
      if (ts.isBindingElement(d) && ts.isVariableDeclaration(d.parent.parent) && /^(process|import\.meta)\.env$/.test(d.parent.parent.initializer?.getText() ?? '')) return `$${(d.propertyName ?? d.name).getText()}$`;
      if (ts.isParameter(d)) { const l = this.calls(d.parent), i = d.parent.parameters.indexOf(d), t = [...new Set(l.map((c) => (c.arguments?.[i] ? go(c.arguments[i]) : d.initializer ? go(d.initializer) : '…')))]; return t.length === 1 ? t[0] : t.length && new Set(t.map((x) => this.#host(x))).size === 1 && this.#host(t[0]) !== WEB ? t[0].replace(/^(\w+:\/\/[^/?#]*|\$\w+\$|\/).*$/s, '$1…') : '…'; }
    }
    return '…';
  }
  #host(t) {
    const m = t.match(/^(?:https?|wss?):\/\/([^/?#]+)/i); if (m && !/[…$]/.test(m[1])) return m[1].toLowerCase().replace(/^.*@/, ''); const v = t.match(/^(?:\w+:\/\/)?[^/…]*?\$(\w+)\$/); if (v) return v[1];
    return !m && /^(\/(?!\/)|\.\.?\/|[\w-]+(\/|$))/.test(t) ? HOME : WEB;
  }
  /** Where a request goes: `fetch(url)`, `axios.post(url, …)`, or a client made with a base address. */
  #address(n) {
    const field = (o, l) => { o = bare(o); if (o && ts.isIdentifier(o)) { const d = this.ad.real(this.ad.sym(o))?.valueDeclaration; if (d && ts.isVariableDeclaration(d) && this.mine(d)) o = bare(d.initializer); } if (!o || !ts.isObjectLiteralExpression(o)) return null; for (const k of l) for (const p of o.properties) if (p.name && p.name.getText() === k) return this.#words(ts.isPropertyAssignment(p) ? p.initializer : p.name); return null; };
    const BASE = ['baseURL', 'baseUrl', 'prefixUrl', 'prefix'], x = bare(n.expression); let root = '', me = ts.isPropertyAccessExpression(x) ? bare(x.expression) : x;
    if (me && ts.isIdentifier(me)) { const d = this.ad.real(this.ad.sym(me))?.valueDeclaration; if (d && ts.isVariableDeclaration(d) && this.mine(d) && d.initializer) { const i = bare(d.initializer); if (ts.isCallExpression(i) || ts.isNewExpression(i)) { root = field(i.arguments?.[0], BASE) ?? (ts.isNewExpression(i) && i.arguments?.[0] ? this.#words(i.arguments[0]) : ''); if (root === '…') root = ''; } } }
    const a = n.arguments?.[0], t = a ? field(a, ['url', 'hostname', 'host']) ?? (ts.isObjectLiteralExpression(bare(a)) ? '' : this.#words(a)) : '', b = root || (a && field(a, BASE)) || (n.arguments ? [...n.arguments].slice(1).map((y) => field(y, BASE)).find(Boolean) : '') || '';
    return this.#host(/^\w+:\/\//.test(t) || !b ? t : b.replace(/\/$/, '') + '/' + t);
  }
  #reply(e) { const s = this.c.getNonNullableType(this.c.getTypeAtLocation(e)).symbol; return s?.name === 'Response' && !!s.declarations?.length && !s.declarations.some((d) => this.mine(d)); }
  /** Requests and replies that belong to the platform itself. */
  #web(n) {
    const d = this.sig(n), nm = d?.name && ts.isIdentifier(d.name) ? d.name.text : '', file = d?.getSourceFile().fileName ?? '', std = !!d && (this.std(d) || /\/node_modules\/(@types\/node|undici-types|@types\/bun|bun-types)\//.test(file)); if (!std) return null;
    if (nm === 'fetch') return this.#outside(this.#address(n)); const e = bare(n.expression); if (ts.isNewExpression(n)) return e.getText() === 'Response' ? this.#outside(REQUESTS) : null;
    if (!ts.isPropertyAccessExpression(e)) return null; if (/^Response\.(json|redirect)$/.test(e.getText())) return this.#outside(REQUESTS);
    const t = this.c.getNonNullableType(this.c.getTypeAtLocation(e.expression)).symbol?.name; return t === 'Request' ? this.#outside(REQUESTS) : t === 'WebSocket' && e.name.text === 'send' ? this.#outside(this.#address(n)) : null;
  }
  /** v8.serialize and v8.deserialize: like JSON, but what comes out does not pass JSON.parse. */
  binary(n) { const d = this.sig(n), nm = d?.name?.getText(); return d && /\/@types\/node\/v8\.d\.ts$/.test(d.getSourceFile().fileName) && /^(de)?serialize$/.test(nm ?? '') ? nm : null; }
  /** The place this call (or tagged template) saves to or reads from, or null. */
  of(n) {
    if (this.known.has(n)) return this.known.get(n); let r = this.#place(this.sig(n)) ?? (ts.isTaggedTemplateExpression(n) ? null : this.#web(n));
    const e = ts.isTaggedTemplateExpression(n) ? n.tag : bare(n.expression);
    if (!r && ts.isPropertyAccessExpression(e)) { const t = this.c.getNonNullableType(this.c.getTypeAtLocation(e.expression)), d = t.symbol?.declarations?.[0]; if (d && !this.mine(d)) r = this.#place(d) ?? (ts.isInterfaceDeclaration(d) && this.std(d) && /^(Storage|IDB)/.test(d.name.text) ? this.#place(d.members[0]) : null); }
    if (r === WEB && !ts.isTaggedTemplateExpression(n)) r = this.#outside(this.#address(n));
    this.known.set(n, r); return r;
  }

  // ---- where it comes from ---------------------------------------------------------------

  /** Everything an expression can be made of: [{ m: place, or null for the rest of the world, or '?', row: not JSON text }]. */
  from(e, seen = new Set(), depth = 0) {
    if (depth === 0) { this.steps = this.cuts = 0; this.env = []; if (!this.#any()) return []; }
    e = bare(e); if (!e) return []; const had = !this.all && this.froms.get(e); if (had) return had;
    if (seen.has(e)) { this.cuts++; return []; } seen.add(e); if (depth > 25 || seen.size > 400 || ++this.steps > 3000) { this.cuts++; return [{ m: '?' }]; }
    const cuts = this.cuts, r = this.#from(e, seen, depth); if (cuts === this.cuts && !this.all) this.froms.set(e, r); return r; // the whole answer, whoever asks
  }
  /** Does this program save anything, or talk to anybody, at all? */
  #any() { if (this.some === undefined) { this.some = this.all; for (const m of this.ad.mods) { const l = this.ad.nodes(m); if (l.calls.some((n) => this.of(n)) || l.all.some((n) => ts.isTaggedTemplateExpression(n) && this.of(n)) || l.props.some((n) => this.#place(this.c.getSymbolAtLocation(n.name)?.valueDeclaration))) { this.some = true; break; } } } return this.some || this.all; }
  #from(e, seen, depth) {
    const go = (x) => this.from(x, seen, depth + 1), all = (l) => l.flatMap(go);
    if (ts.isLiteralExpression(e) || ts.isObjectLiteralExpression(e) || [K.NullKeyword, K.TrueKeyword, K.FalseKeyword, K.ThisKeyword].includes(e.kind) || isFn(e)) return [];
    if (ts.isTemplateExpression(e)) return all(e.templateSpans.map((x) => x.expression));
    if (ts.isArrayLiteralExpression(e)) return all(e.elements.map((x) => (ts.isSpreadElement(x) ? x.expression : x)));
    if (ts.isConditionalExpression(e)) return all([e.whenTrue, e.whenFalse]);
    if (ts.isBinaryExpression(e)) return e.operatorToken.kind === K.EqualsToken ? go(e.right) : all([e.left, e.right]);
    if (ts.isPrefixUnaryExpression(e)) return go(e.operand);
    if (ts.isTaggedTemplateExpression(e)) { const m = this.of(e); return [{ m, row: 1 }]; }
    if (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) {
      const s = ts.isPropertyAccessExpression(e) ? this.c.getSymbolAtLocation(e.name) : null, d = s?.valueDeclaration, m = d && this.#place(d), r = go(e.expression);
      if (m && !r.some((x) => x.m && x.m !== '?')) return [{ m, row: 1 }]; if (r.length) return r;
      if (d && this.mine(d)) return this.#stored(s, d, go); return d && !this.mine(d) ? [{ m: null }] : [];
    }
    if (ts.isCallExpression(e)) {
      const f = this.callee(e); if (f) { // inside, its parameters are what this call hands in
        if (this.env.some((x) => x.f === f) || this.env.length > 6) { this.cuts++; return this.returns(f).flatMap(go); }
        this.env.push({ f, call: e }); const inner = new Set(seen); try { return this.returns(f).flatMap((x) => this.from(x, inner, depth + 1)); } finally { this.env.pop(); }
      }
      const nm = this.name(e), last = nm.split('.').pop(), x = bare(e.expression), me = ts.isPropertyAccessExpression(x) ? x.expression : null;
      if (nm === 'JSON.parse') { const l = go(e.arguments[0]); return l.length ? l.map(({ row, ...y }) => y) : [{ m: '?' }]; }
      if (this.binary(e) === 'deserialize') { const l = go(e.arguments[0]); return l.length ? l.map((y) => ({ ...y, row: 1 })) : [{ m: '?', row: 1 }]; }
      const m = this.of(e); if (m) return [{ m, row: 1 }];
      if (PARSE.test(nm)) return all([...e.arguments].map((a) => (ts.isSpreadElement(a) ? a.expression : a)));
      if (me && last === 'map' && e.arguments[0] && isFn(e.arguments[0])) { const r = this.returns(e.arguments[0]).flatMap(go); return r.length ? r : go(me); }
      if (me && PASS.test(last)) { const g = last === 'then' && e.arguments[0] && isFn(e.arguments[0]) ? this.returns(e.arguments[0]).flatMap(go) : []; const r = g.length ? g : go(me); if (!r.some((x) => x.m && x.m !== '?') && this.#reply(me)) { const m = this.#outside(WEB); if (m) return [{ m, row: 1 }]; } return r; }
      const l = all([...e.arguments].map((a) => (ts.isSpreadElement(a) ? a.expression : a))).filter((y) => y.m); return l.length && !this.std(this.sig(e)) ? l : [{ m: null }];
    }
    if (ts.isIdentifier(e)) {
      const s = this.ad.real(this.ad.sym(e)), d = s?.valueDeclaration; if (!d) return [];
      if (!this.mine(d)) return this.std(d) || e.text === 'undefined' ? [] : [{ m: null }]; return this.#stored(s, d, go);
    }
    return [];
  }
  #stored(s, d, go) {
    const out = [];
    if (ts.isBindingElement(d)) { let x = d; while (ts.isBindingElement(x)) x = x.parent.parent; return this.#declared(x, go); }
    out.push(...this.#declared(d, go));
    for (const n of this.uses(s)) { let x = n; while (wrapper(x.parent)) x = x.parent; const p = x.parent; if (ts.isBinaryExpression(p) && p.left === x && p.operatorToken.kind >= K.FirstAssignment && p.operatorToken.kind <= K.LastAssignment) out.push(...go(p.right)); }
    return out;
  }
  #declared(d, go) {
    if (ts.isVariableDeclaration(d)) return ts.isForOfStatement(d.parent.parent) ? go(d.parent.parent.expression) : d.initializer ? go(d.initializer) : [];
    if ((ts.isPropertyDeclaration(d) || ts.isPropertyAssignment(d)) && d.initializer) return go(d.initializer); if (ts.isShorthandPropertyAssignment(d)) return go(d.name);
    if (!ts.isParameter(d)) return [];
    const f = d.parent, i = f.parameters.indexOf(d); let p = f.parent; while (p && wrapper(p)) p = p.parent;
    if (p && (ts.isCallExpression(p) || ts.isNewExpression(p)) && p.arguments?.includes(f)) { // handed to a library: rows.map((r) => …), fs.readFile(p, (e, data) => …)
      const g = this.callee(p); if (!g) { const m = this.of(p); if (m) return [{ m, row: 1 }]; const x = bare(p.expression); return ts.isPropertyAccessExpression(x) ? go(x.expression) : [{ m: null }]; }
    }
    const k = this.env.findLastIndex((x) => x.f === f), one = k >= 0 && this.env[k].call.arguments?.[i];
    if (one && !this.env[k].call.arguments.slice(0, i + 1).some(ts.isSpreadElement)) { const was = this.env; this.cuts++; this.env = was.slice(0, k); try { return go(one); } finally { this.env = was; } }
    const l = this.calls(f).filter((c) => { for (let x = c; x; x = x.parent) if (x === f) return false; return true; }), given = l.map((c) => c.arguments?.[i]).filter(Boolean);
    return given.length ? given.flatMap((a) => (ts.isSpreadElement(a) ? go(a.expression) : go(a))) : [{ m: '?' }];
  }
  returns(f) {
    if (!f.body) return []; if (!ts.isBlock(f.body)) return [f.body];
    const out = [], v = (n) => { if (isFn(n) || ts.isClassLike(n)) return; if (ts.isReturnStatement(n) && n.expression) out.push(n.expression); ts.forEachChild(n, v); }; v(f.body); return out;
  }

  // ---- where it goes ------------------------------------------------------------------------

  /** Every place a value ends up in, as text or as it is. */
  to(n, seen = new Set(), depth = 0) {
    if (seen.has(n)) return []; seen.add(n); if (depth > 25 || seen.size > 400) return [{ m: '?' }];
    const p = n.parent, on = (x = p) => this.to(x, seen, depth + 1), uses = (s) => this.uses(s).flatMap((x) => { let y = x; while (wrapper(y.parent)) y = y.parent; return ts.isBinaryExpression(y.parent) && y.parent.left === y ? [] : on(x); });
    if (wrapper(p) || ts.isTemplateSpan(p) || ts.isSpreadElement(p) || ts.isArrayLiteralExpression(p) || ts.isObjectLiteralExpression(p) || ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) return on();
    if (ts.isTemplateExpression(p)) return ts.isTaggedTemplateExpression(p.parent) ? [{ m: this.of(p.parent) }] : on();
    if (ts.isConditionalExpression(p)) return p.condition === n ? [] : on();
    if (ts.isBinaryExpression(p)) {
      if (p.operatorToken.kind < K.FirstAssignment || p.operatorToken.kind > K.LastAssignment) return /^(string|any)$/.test(this.c.typeToString(this.c.getBaseTypeOfLiteralType(this.c.getTypeAtLocation(p)))) || [K.BarBarToken, K.QuestionQuestionToken].includes(p.operatorToken.kind) ? on() : [];
      if (p.right !== n) return []; const t = bare(p.left), s = ts.isIdentifier(t) ? this.ad.real(this.ad.sym(t)) : ts.isPropertyAccessExpression(t) ? this.c.getSymbolAtLocation(t.name) : null; return s?.valueDeclaration && this.mine(s.valueDeclaration) ? uses(s) : [{ m: null }];
    }
    if (ts.isVariableDeclaration(p) && p.initializer === n || ts.isPropertyDeclaration(p) && p.initializer === n) { const s = p.name && this.c.getSymbolAtLocation(p.name); return s ? uses(s) : [{ m: '?' }]; }
    if (ts.isReturnStatement(p) || ts.isArrowFunction(p) && p.body === n) {
      let f = p; while (f && !isFn(f)) f = f.parent; if (!f) return []; if (f === this.stop) return [{ back: 1 }]; let q = f.parent; while (q && wrapper(q)) q = q.parent;
      if (q && ts.isCallExpression(q) && q.arguments.includes(f) && !this.callee(q)) { const m = this.of(q); return m ? [{ m }] : on(q); } // list.map((x) => JSON.stringify(x))
      const l = this.calls(f); return l.length ? l.flatMap((c) => on(c)) : [{ m: '?' }];
    }
    if ((ts.isCallExpression(p) || ts.isNewExpression(p)) && p.arguments?.includes(n)) {
      const f = this.callee(p); if (f) { const q = f.parameters[Math.min(p.arguments.indexOf(n), f.parameters.length - 1)], s = q && ts.isIdentifier(q.name) && this.c.getSymbolAtLocation(q.name); return s ? uses(s) : [{ m: '?' }]; }
      const m = this.of(p); if (m) return [{ m }]; const nm = this.name(p); if (PARSE.test(nm) || /\.concat$/.test(nm)) return on();
      if (/\.(push|unshift)$/.test(nm)) { const x = bare(bare(p.expression).expression), s = ts.isIdentifier(x) ? this.ad.real(this.ad.sym(x)) : null; return s?.valueDeclaration && this.mine(s.valueDeclaration) ? uses(s) : [{ m: '?' }]; }
      return /^console\./.test(nm) ? [] : [{ m: null }];
    }
    if (ts.isPropertyAccessExpression(p) && p.expression === n) return ts.isCallExpression(p.parent) && PASS.test(p.name.text) ? on(p.parent) : [];
    return [];
  }
  /** Does this value do nothing but leave the function it is in, as its result? */
  only(n, f) { this.stop = f; try { const l = this.to(n); return l.length > 0 && l.every((x) => x.back); } finally { this.stop = null; } }
  /** One answer: a place, null for elsewhere, '?' if nobody can tell, or 'mixed'. */
  settle(l) { const s = new Set(l.map((x) => x.m)), m = [...s].filter((x) => x && x !== '?'); if (m.length > 1 || m.length && s.has(null)) return 'mixed'; return m[0] ?? (s.has('?') ? '?' : null); }
}
