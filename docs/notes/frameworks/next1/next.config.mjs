import { withMidair } from '../midair/src/bundlers/next-config.js';
export default withMidair({ turbopack: { root: import.meta.dirname } });
