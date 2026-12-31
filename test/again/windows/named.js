// Says which function of midair's part it was: node named.js <map of the linker> <what was said>
import fs from 'node:fs'; const [map, said] = process.argv.slice(2).map((f) => fs.readFileSync(f, 'utf8'));
const base = parseInt(/Preferred load address is ([0-9a-f]+)/i.exec(map)[1], 16); const all = [...map.matchAll(/^ [0-9a-f]{4}:[0-9a-f]{8}\s+(\S+)\s+([0-9a-f]{16})/gim)].map((m) => [parseInt(m[2], 16) - base, m[1]]).sort((a, b) => a[0] - b[0]);
const name = (at) => { let k = null; for (const s of all) { if (s[0] > at) break; k = s; } return k ? `${k[1].replace(/^_ZN|17h[0-9a-f]{16}E$/g, '').slice(0, 80)}+${(at - k[0]).toString(16)}` : '?'; };
for (const l of said.split(/\r?\n/)) if (/broke in|is right|wrong|the same as|ended with|right after/.test(l)) console.log(l.replace(/midair_outside\.dll\+([0-9a-f]+)/g, (_, a) => name(parseInt(a, 16))).slice(0, 1500));
