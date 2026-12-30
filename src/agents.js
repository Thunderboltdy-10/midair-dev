// A short notice in AGENTS.md, so that coding agents know this program is updated while it runs.
import fs from 'node:fs';
import path from 'node:path';

const BEGIN = '<!-- BEGIN:midair-agent-rules -->', END = '<!-- END:midair-agent-rules -->';
const rules = (python) => `${BEGIN}

## This program is updated while it runs

midair puts new versions into running copies without a restart. When your code arrives, values made by the old code are still in memory.

- **New meaning, new name.** If a value changes its unit, scale or meaning (euros to cents), rename it (\`${python ? 'price_cents' : 'priceCents'}\`), and change everything that stores or uses it in the same release.
- ${python ? 'Avoid `getattr`, `setattr` and `**kwargs` for stored data. midair cannot follow them.' : 'Avoid `any` for stored data. midair cannot follow or convert it.'}
${python ? '' : "- Objects that hold something outside the program (a graphics card, a device) cannot be converted. List their files under `renew`, and build them again when the update arrives.\n"}- Put the body of a loop that never ends in a function of its own, or it can hold up an update.
${python ? '' : "- If a value changes its meaning, midair converts what is saved or sent to outside services where the developer answered `'kept'`. Do not convert it a second time.\n"}- After changing code, run \`npx midair plan\`. It publishes nothing. If it asks something you cannot tell from the code, ask the developer. Never answer just to get past it.
- Do not run \`midair release\` unless asked, and never print or commit \`midair.key\`.

More: \`node_modules/midair/README.md\`. This block was added by \`midair init\`; delete it if you do not want it.

${END}`;

/** Adds the notice, or brings it up to date. Everything else in the file stays as it is. */
export function writeNotice(dir, { python = false } = {}) {
  const f = path.join(dir, 'AGENTS.md'), had = fs.existsSync(f), old = had ? fs.readFileSync(f, 'utf8') : '';
  const nl = old.includes('\r\n') ? '\r\n' : '\n', text = rules(python).replaceAll('\n', nl), i = old.indexOf(BEGIN), j = old.indexOf(END, i);
  if (i >= 0 && j < 0) throw new Error(`AGENTS.md has '${BEGIN}' without its end. Remove that line and try again.`);
  const now = i >= 0 ? old.slice(0, i) + text + old.slice(j + END.length) : old.trim() ? old.replace(/\s*$/, '') + nl + nl + text + nl : text + nl;
  if (now === old) return 'unchanged';
  fs.writeFileSync(f, now); return had ? 'updated' : 'created';
}
