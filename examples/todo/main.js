import { midair } from '../../js/electron/main.js';
midair({ url: RELEASES, every: EVERY, window: { width: 760, height: 620, title: 'Todo' } });
