// Takes a directory away. Windows lets go of one only when the last program in it is really gone, and that takes a moment longer than ending it.
import { rmSync } from 'node:fs';
export function away(dir) { for (let i = 0; ; i++) try { return rmSync(dir, { recursive: true, force: true }); } catch (e) { if (i >= 100 || !['EBUSY', 'EPERM', 'ENOTEMPTY', 'EACCES'].includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); } }
