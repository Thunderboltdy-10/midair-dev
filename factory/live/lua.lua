local mode = arg[1]
if mode == "generational" then collectgarbage("generational") elseif mode == "fast" then collectgarbage("incremental", 100, 1000) elseif mode == "slow" then collectgarbage("incremental", 110, 20) end
local made = 0
local function value() return { v = 1000, s = "version 1000 with a long text that is not kept only once" } end
local function make(i) made = made + 1; local own = i; return function(d) own = own + d; return value().v, own, i end end
local all = {}
for i = 1, 5000 do all[i] = make(i) end
local sum, last, seen, n = {}, 0, 0, 0
local t = os.clock()
while os.clock() - t < 4 do
  n = n + 1
  local k = n % 5000 + 1
  local v, own, i = all[k](1)
  sum[k] = (sum[k] or 0) + 1
  assert(i == k and own == k + sum[k], "state lost")
  assert(v >= last, "went back from " .. last .. " to " .. v)
  if v ~= last then last = v; seen = seen + 1 end
  local x = value() assert(x.s == "version " .. x.v .. " with a long text that is not kept only once", x.s)
  if n % 7 == 0 then all[k] = make(k); sum[k] = 0 end
  local junk = {} for j = 1, 20 do junk[j] = { j, tostring(j) .. "x" .. n } end
end
collectgarbage() collectgarbage()
print("ok " .. seen .. " versions, " .. n .. " rounds")
