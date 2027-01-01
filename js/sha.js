// What everything is called by: the SHA-256 digest of its bytes.
import { createHash } from 'node:crypto';
export const sha = (b) => createHash('sha256').update(b).digest('hex');
