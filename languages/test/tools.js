// Fetches the compilers that the tests use and that do not come with the machine: node languages/test/tools.js
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const to = process.env.MIDAIR_TOOLS ?? fileURLToPath(new URL('../../.midair/tools', import.meta.url)), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const JARS = {
  'org/jetbrains/kotlin/kotlin-compiler-embeddable/2.0.21': '9fa8cdd1de0dccffe154c997d423ec6b5f53cd6d9177e3a77a9b0de03fb1bc81',
  'org/jetbrains/kotlin/kotlin-stdlib/2.0.21': 'f31cc53f105a7e48c093683bbd5437561d1233920513774b470805641bedbc09',
  'org/jetbrains/kotlin/kotlin-reflect/1.6.10': '3277ac102ae17aad10a55abec75ff5696c8d109790396434b496e75087854203',
  'org/jetbrains/intellij/deps/trove4j/1.0.20200330': 'c5fd725bffab51846bf3c77db1383c60aaaebfe1b7fe2f00d23fe1b7df0a439d',
  'org/jetbrains/kotlinx/kotlinx-coroutines-core-jvm/1.6.4': 'c24c8bb27bb320c4a93871501a7e5e0c61607638907b197aef675513d4c820be',
  'org/jetbrains/annotations/13.0': 'ace2a10dc8e2d5fd34925ecac03e4988b2c0f851650c94b8cef49ba1bd111478',
  'org/scala-lang/scala-compiler/2.13.15': '4c200cd193c082bec14a2a2dffe6a1ba5f8130b1b27c79ee54c936dfcafc8ed9',
  'org/scala-lang/scala-library/2.13.15': '8e4dbc3becf70d59c787118f6ad06fab6790136a0699cd6412bc9da3d336944e',
  'org/scala-lang/scala-reflect/2.13.15': '78d0cc350e1ee42d87c6e11cf5b0dc7bf0b70829c00aa38f27bfb019d439dc11',
};
fs.mkdirSync(to, { recursive: true });
for (const [at, sum] of Object.entries(JARS)) {
  const [name, version] = at.split('/').slice(-2), file = `${name}-${version}.jar`, f = path.join(to, file), is = (b) => crypto.createHash('sha256').update(b).digest('hex') === sum; if (fs.existsSync(f) && is(fs.readFileSync(f))) continue;
  for (let k = 0; ; k++) { const r = await fetch(`https://repo1.maven.org/maven2/${at}/${file}`).catch((e) => ({ status: String(e) })); if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); if (!is(b)) throw new Error(file + ' is not what it was'); fs.writeFileSync(f, b); break; } if (k === 6) throw new Error(`${file}: ${r.status}`); await wait(3000 * 2 ** k); }
}
