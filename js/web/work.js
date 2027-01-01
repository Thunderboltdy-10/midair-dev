// Examines one release away from the page, so that nobody notices.
import { Core } from '../core.js'; import { examine } from '../examine.js';
onmessage = async ({ data: { core, given } }) => postMessage(examine(new Core(await WebAssembly.compile(await (await fetch(core)).arrayBuffer())), given));
