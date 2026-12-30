function counter(start) { let n = start; return function (x) { n = n + 1; return "old " + x * 2 + " call " + n; }; }
function better(start) { let n = start; return function (x) { n = n + 1; return "NEW " + x * 3 + " call " + n; }; }
const held = [counter(0)], fresh = better(100);
for (let i = 1; i <= 3; i++) print(held[0](i)); print(fresh(1)); for (let i = 4; i <= 6; i++) print(held[0](i));
