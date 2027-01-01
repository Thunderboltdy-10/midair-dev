import { app } from 'electron'; import fs from 'node:fs'; import path from 'node:path';
import { midair } from '../../js/electron/main.js';
const home = path.join(app.getPath('userData'), 'notes'); fs.mkdirSync(home, { recursive: true });
midair({ url: RELEASES, every: EVERY, window: { width: 760, height: 520, title: 'Notes' }, env: { NOTES_HOME: home } });
