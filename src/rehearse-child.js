import { $r } from './runtime/core.js';
const o = JSON.parse(process.env.MIDAIR_REHEARSAL), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (e) => process.send({ midair: 1, error: String(e?.stack ?? e) });
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
(async () => {
  await sleep(o.settleMs);
  const check = o.check ? (await import(o.check)).default : null;
  if (check) await check('before');
  const report = await $r.apply(await import(o.update));
  await sleep(o.settleMs);
  if (check) await check('after');
  process.send({ midair: 1, report });
})().catch(fail);
