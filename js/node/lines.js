/** One JSON value in each line. */
export function lines(s, f) { let rest = ''; s.setEncoding('utf8'); s.on('data', (x) => { const l = (rest + x).split('\n'); rest = l.pop(); for (const y of l) f(JSON.parse(y)); if (rest.length > 1 << 24) s.destroy(); }); }
