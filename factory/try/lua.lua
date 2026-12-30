local function counter(start) local n = start return function(x) n = n + 1 return "old " .. x * 2 .. " call " .. n end end
local function better(start) local n = start return function(x) n = n + 1 return "NEW " .. x * 3 .. " call " .. n end end
local held, new = { counter(0) }, better(100)
for i = 1, 3 do print(held[1](i)) end print(new(1)) for i = 4, 6 do print(held[1](i)) end
