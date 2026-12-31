// Real programs: where they come from, how one starts them, and what somebody does with them. None of this is known to midair: it only gets the command.
import net from 'node:net';
const json = (body, method = 'POST', more = {}) => ({ method, body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...more } });
export const projects = {
  'json-server': {
    from: 'typicode/json-server', only: ['src', 'views', 'package.json'], needs: ['package.json', 'pnpm-lock.yaml'], ready: 'npm install --omit=dev --ignore-scripts --no-audit --no-fund --no-package-lock',
    files: { 'db.json': JSON.stringify({ posts: [{ id: '1', title: 'first', views: 100 }], comments: [{ id: '1', text: 'hello', postId: '1' }] }) }, start: (port) => ['node', '--experimental-strip-types', '--no-warnings', 'src/bin.ts', 'db.json', '--port', port],
    /* It loses a change now and then, also without midair, if the next one comes while it reads its own file again. */ pace: 40, async use(web, n, me) { const made = await web(`/posts`, json({ title: `post ${n}`, views: n * 7 })); me.last = made.json?.id ?? me.last; await web(`/posts/${me.last}`, json({ views: n * 8 }, 'PATCH')); await web('/posts?_sort=-views'); await web('/posts?_page=1&_per_page=2'); await web('/posts?views_gt=20&_embed=comments'); await web('/nothing'); if (n % 3 === 2) await web(`/posts/${me.last}`, { method: 'DELETE' }); await web('/'); },
  },
  datasette: {
    from: 'simonw/datasette', only: ['datasette', 'pyproject.toml', 'setup.py'], needs: ['pyproject.toml', 'setup.py'], ready: 'python3 -m venv .venv && .venv/bin/pip -q install -e .',
    before: (dir) => `python3 -c "import sqlite3; c = sqlite3.connect('shop.db'); c.executescript('create table things (id integer primary key, name text, price real); insert into things values (1, \\'pen\\', 1.5), (2, \\'book\\', 12.25)')"`,
    start: (port) => ['.venv/bin/python', '-m', 'datasette', 'shop.db', '--port', port, '--secret', 'no-secret', '--root', '--setting', 'default_allow_sql', 'on'], token: '.venv/bin/python -m datasette create-token root --secret no-secret',
    async use(web, n, me) { const auth = { authorization: `Bearer ${me.token}` }; await web('/shop/things/-/insert', json({ rows: [{ name: `thing ${n}`, price: n * 1.25 }] }, 'POST', auth)); await web('/shop/things.json?_shape=objects&_sort_desc=id'); await web('/shop/things?price__gt=2'); await web(`/shop/things/${n + 1}.json`); await web('/shop.json?sql=select+count(*)+as+n,+sum(price)+as+total+from+things'); if (n % 3 === 2) await web(`/shop/things/${n}/-/update`, json({ update: { name: 'renamed' } }, 'POST', auth)); await web('/'); await web('/-/settings.json'); },
  },
  kanboard: {
    from: 'kanboard/kanboard', only: ['app', 'assets', 'index.php', 'jsonrpc.php', 'libs', 'vendor', 'config.default.php', 'plugins', 'data', 'composer.lock'], needs: ['composer.lock'], ready: 'true', files: { 'config.php': "<?php define('DEBUG', false); define('ENABLE_URL_REWRITE', false);" }, start: (port) => ['php', '-S', `127.0.0.1:${port}`, '-t', '.'],
    async use(web, n, me) {
      const field = (r, k) => new RegExp(`name="${k}"[^>]*value="([^"]*)"|value="([^"]*)"[^>]*name="${k}"`).exec(r.text)?.slice(1).find(Boolean) ?? ''; const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
      if (!me.in) { const r = await web('/?controller=AuthController&action=login'); await web('/?controller=AuthController&action=check', form({ csrf_token: field(r, 'csrf_token'), username: 'admin', password: 'admin' })); me.in = true; }
      let r = await web('/?controller=ProjectCreationController&action=create'); await web('/?controller=ProjectCreationController&action=save', form({ csrf_token: field(r, 'csrf_token'), name: `Project ${n}`, identifier: '', task_limit: '0' })); r = await web(`/?controller=TaskCreationController&action=show&project_id=1`); await web(`/?controller=TaskCreationController&action=save&project_id=1`, form({ csrf_token: field(r, 'csrf_token'), title: `Task ${n}`, column_id: '1', swimlane_id: '1', color_id: 'yellow', score: String(n) })); await web('/?controller=BoardViewController&action=show&project_id=1'); await web('/?controller=DashboardController&action=show'); await web('/?controller=ProjectListController&action=show');
    },
  },
  memos: {
    from: 'usememos/memos', only: ['cmd', 'core', 'filter', 'internal', 'markdown', 'provider', 'server', 'store', 'proto', 'go.mod'], build: 'go build -o memos ./cmd/memos', made: ['memos'], start: (port) => ['./memos', '--port', port, '--data', 'data', '--rate-limit=false'], before: () => 'mkdir data',
    async use(web, n, me) {
      if (!me.in) { await web('/api/users', json({ username: 'ann', password: 'secret-pass-1', role: 'ADMIN' })); me.in = (await web('/api/auth/signin', json({ passwordCredentials: { username: 'ann', password: 'secret-pass-1' } }))).json?.accessToken; } const auth = { authorization: `Bearer ${me.in}` }, as = { headers: auth };
      const { json: m } = await web('/api/memos', json({ content: `# Thing ${n}\n\nwith a #tag${n % 3} and [a link](https://example.com/${n})\n\n- [ ] to do\n- [x] done`, visibility: n % 2 ? 'PUBLIC' : 'PRIVATE' }, 'POST', auth)); await web(`/api/${m?.name}`, json({ content: `changed ${n} #new`, pinned: n % 4 === 0 }, 'PATCH', auth)); await web(`/api/${m?.name}/reactions`, json({ reaction: { contentId: m?.name, reactionType: '👍' } }, 'POST', auth)); await web('/api/memos?pageSize=5', as); await web(`/api/${m?.name}`, as);
      await web('/api/users/ann/stats', as); await web('/api/users', as); if (n % 3 === 2) await web(`/api/${m?.name}`, { method: 'DELETE', headers: auth }); await web('/api/instance/profile'); await web('/api/memos');
    },
  },
  petclinic: {
    from: 'spring-projects/spring-petclinic', only: ['src/main', 'pom.xml'], build: 'rm -rf target app && mvn -q -B -Dmaven.test.skip=true -Dcheckstyle.skip -Dspring-javaformat.skip package && java -Djarmode=tools -jar target/*.jar extract --destination app && mv app/*.jar app/app.jar', made: ['app'], start: (port) => ['java', '-jar', 'app/app.jar', `--server.port=${port}`],
    async use(web, n) {
      const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() }); await web('/owners/new', form({ firstName: `Ann${'abcdefghij'[n % 10]}`, lastName: `Lee${'abcdefghij'[n % 10]}`, address: `Street ${n}`, city: 'Rome', telephone: String(1000000000 + n) })); await web(`/owners/${11 + n}`); await web(`/owners/${11 + n}/pets/new`, form({ name: `Rex ${n}`, birthDate: '2020-02-03', type: 'dog' })); await web(`/owners/${11 + n}/pets/${14 + n}/visits/new`, form({ date: '2026-05-06', description: `visit ${n}` })); await web(`/owners/${11 + n}`);
      await web('/owners?lastName=Lee'); await web('/owners?page=2&lastName='); await web('/vets.html'); await web('/vets'); await web('/owners/find'); await web(`/owners/${11 + n}/edit`, form({ firstName: 'Bo', lastName: '', address: 'x', city: 'y', telephone: '1' })); await web('/oups'); await web('/');
    },
  },
  miniserve: {
    from: 'svenstaro/miniserve', only: ['src', 'data', 'Cargo.toml', 'Cargo.lock'], build: 'cargo build -q', made: ['target/debug/miniserve'], before: () => 'mkdir -p files/in && echo one > files/one.txt && echo two > files/in/two.txt', start: (port) => ['target/debug/miniserve', '-p', port, '-i', '127.0.0.1', '-u', '-U', '-o', 'rename', '--enable-tar', '--enable-zip', 'files'],
    async use(web, n) { const b = `--xx\r\nContent-Disposition: form-data; name="path"; filename="up${n}.txt"\r\nContent-Type: text/plain\r\n\r\nwords ${n}\r\n--xx--\r\n`; await web('/upload?path=/in', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=xx' }, body: b }); await web(`/in/up${n}.txt`); await web('/in/?sort=name&order=asc'); await web('/one.txt'); await web('/in/?raw=true'); await web('/nothing'); await web('/in?download=tar'); await web('/'); },
  },
  redis: {
    from: 'redis/redis', only: ['src', 'deps', 'Makefile', 'redis.conf', 'modules'], build: 'make -j4 MALLOC=libc OPTIMIZATION=-O1 REDIS_CFLAGS= BUILD_WITH_MODULES=no redis-server', made: ['src/redis-server'], start: (port) => ['./src/redis-server', '--port', port, '--save', '', '--appendonly', 'yes'],
    talk: 'line', async use(say, n) { await say(`SET name:${n} value${n}`); await say(`INCRBY total ${n * 3}`); await say('GET total'); await say(`RPUSH list a${n} b${n}`); await say('LRANGE list 0 -1'); await say(`ZADD scores ${n} p${n}`); await say('ZRANGE scores 0 -1 WITHSCORES'); await say(`HSET h f${n} ${n}`); await say('HGETALL h'); await say(`EXPIRE name:${n} 100`); await say(`TTL name:${n}`); await say('DBSIZE'); await say('OBJECT ENCODING list'); await say(`XADD s ${n + 1}-1 k v${n}`); await say('XRANGE s - +'); await say('WRONG'); },
  },
};
/// A line to somebody who speaks redis's language.
export class Line { constructor(port) { this.b = ''; this.s = net.connect(port, '127.0.0.1'); this.s.on('data', (d) => { this.b += d.toString('latin1'); this.look(); }); this.s.on('close', () => { this.closed = true; this.no?.(new Error('the connection was lost')); }); this.s.on('error', () => {}); }
  size(i) { const e = this.b.indexOf('\r\n', i); if (e < 0) return -1; const n = +this.b.slice(i + 1, e); if (this.b[i] === '$' || this.b[i] === '=') return n < 0 ? e + 2 : this.b.length >= e + 4 + n ? e + 4 + n : -1; if (this.b[i] === '*' || this.b[i] === '%') { let at = e + 2; for (let k = 0; k < n; k++) { at = this.size(at); if (at < 0) return -1; } return at; } return e + 2; }
  look() { if (!this.b) return; const n = this.size(0); if (n >= 0) { const r = this.b.slice(0, n); this.b = this.b.slice(n); this.ok?.(r); } } say(t) { return new Promise((ok, no) => { this.ok = ok; this.no = no; if (this.closed) no(new Error('the connection was lost')); this.s.write(t + '\r\n'); }); } end() { this.s.destroy(); } }
