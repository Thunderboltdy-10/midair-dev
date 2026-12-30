// next.config: export default withMidair({ … })
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const loader = fileURLToPath(new URL('./next-loader.cjs', import.meta.url));
export function withMidair(config = {}) {
  const root = process.cwd(), use = { loader, options: { root } }, gen = './.midair/files/midair.gen.js';
  return {
    ...config,
    turbopack: { ...config.turbopack, resolveAlias: { ...config.turbopack?.resolveAlias, $midair: gen }, rules: { ...config.turbopack?.rules, '*.{ts,tsx,js,jsx,mjs,mts}': { condition: { all: ['browser', { not: 'foreign' }] }, loaders: [use] } } },
    webpack(c, o) {
      if (!o.isServer) c.module.rules.unshift({ test: /\.[cm]?[jt]sx?$/, exclude: /node_modules/, enforce: 'pre', use: [use] });
      c.resolve.alias.$midair = path.join(root, gen); return config.webpack ? config.webpack(c, o) : c;
    },
  };
}
export default withMidair;
