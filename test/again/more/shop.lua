local socket = require 'socket'
local name, price, n, total = 'ONE', 5, 0, 0
local f = io.open('/dev/urandom', 'rb'); local token = f:read(16):gsub('.', function(c) return ('%02x'):format(c:byte()) end); f:close()
local l = assert(socket.bind('*', os.getenv 'PORT')); l:settimeout(0)
local all, later = { l }, {}
local function answer(c, b) c:settimeout(5); c:send(('HTTP/1.1 200 OK\r\ncontent-length: %d\r\n\r\n%s'):format(#b, b)); c:settimeout(0) end
while true do
  local wait; for _, x in ipairs(later) do local d = math.max(0, x[1] - socket.gettime()); wait = wait and math.min(wait, d) or d end
  for _, s in ipairs((socket.select(all, nil, wait))) do
    if s == l then local c = l:accept(); if c then c:settimeout(0); all[#all + 1] = c end else
      local first, e = s:receive '*l'; if first then
        s:settimeout(5); repeat local h = s:receive '*l' until not h or h == ''; s:settimeout(0); n, total = n + 1, total + price
        local f = io.open('sales.txt', 'a'); f:write(price, '\n'); f:close(); local sold = 0; for x in io.lines 'sales.txt' do sold = sold + tonumber(x) end
        local b = ('{"name":"%s","n":%d,"total":%d,"sold":%d,"token":"%s","luck":%s}'):format(name, n, total, sold, token, math.random())
        if first:find '^GET /slow' then later[#later + 1] = { socket.gettime() + 0.4, s, b } else answer(s, b) end
      elseif e == 'closed' then for i, x in ipairs(all) do if x == s then table.remove(all, i) end end; s:close() end
    end
  end
  for i = #later, 1, -1 do if later[i][1] <= socket.gettime() then local x = table.remove(later, i); answer(x[2], x[3]) end end
end
