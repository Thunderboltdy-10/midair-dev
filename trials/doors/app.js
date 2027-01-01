// an ordinary program: closures, classes, private fields, a timer, an async loop that never ends, a generator held open
const made = []; let n = 0;
class Cart { #items = []; add(p) { this.#items.push(p); return this; } total() { return 'v1 ' + this.#items.reduce((a, b) => a + b, 0); } }
function counter() { let c = 0; return () => 'v1 ' + ++c; }
const cart = new Cart().add(5).add(6), held = counter(), arrow = (x) => `v1 ${x}`;
function tick() { n++; return 'v1 ' + n; }
async function forever() { for (;;) { await new Promise((r) => setTimeout(r, 5)); last = step(); } }
function step() { return 'v1 step'; } let last;
forever();
module.exports = { look: () => [cart.total(), held(), arrow(1), tick(), last], Cart };
