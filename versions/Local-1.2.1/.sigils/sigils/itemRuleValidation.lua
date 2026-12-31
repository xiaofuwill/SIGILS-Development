-- The runtime owns plain Lua arrays. CC JSON distinguishes [] from {} only
-- with parse_empty_array and the shared textutils.empty_json_array sentinel.
local Items = {}
local rowKeys = {itemId=true, enabled=true, refillBelow=true, refillTo=true,
  reserve=true, limit=true, match=true, conditions=true}
local conditionKeys = {side=true, itemId=true, op=true, value=true}
local ops = {lt=true, le=true, eq=true, ne=true, ge=true, gt=true}
local counters = {'refillBelow', 'refillTo', 'reserve', 'limit'}

function Items.validId(id)
  return type(id) == 'string' and #id <= 256 and id:match('^[a-z0-9_.-]+:[a-z0-9_./-]+$') ~= nil
end

function Items.validCount(n)
  return type(n) == 'number' and n >= 0 and n <= 2147483647 and n % 1 == 0
end

local function count(list, max, fromJSON)
  if type(list) ~= 'table' or (textutils and list == textutils.json_null) then return nil end
  local n = 0
  for k in pairs(list) do
    if type(k) ~= 'number' or k % 1 ~= 0 or k < 1 or k > max then return nil end
    n = n + 1
  end
  for i = 1, n do if list[i] == nil then return nil end end
  if n == 0 and fromJSON and textutils and list ~= textutils.empty_json_array then return nil end
  return n
end

local function object(value, allowed, path)
  if type(value) ~= 'table' then return false, path .. ' must be an object' end
  for k in pairs(value) do
    if not allowed[k] then return false, path .. ' contains unsupported field: ' .. tostring(k) end
  end
  if not Items.validId(value.itemId) then return false, path .. '.itemId must be a lowercase registry ID' end
  return true
end

local function validateCondition(c, path)
  local ok, err = object(c, conditionKeys, path)
  if not ok then return false, err end
  if c.side ~= 'source' and c.side ~= 'target' then return false, path .. '.side must be source or target' end
  if not ops[c.op] then return false, path .. '.op must be lt, le, eq, ne, ge or gt' end
  if not Items.validCount(c.value) then return false, path .. '.value must be an integer from 0 to 2147483647' end
  return true
end

-- The group, not any member's local row order, owns the scheduling order.
function Items.validateOrder(order)
  local n = count(order, 16)
  if not n or n == 0 then return false, 'itemOrder must be an array of 1 to 16 IDs' end
  local seen = {}
  for i, id in ipairs(order) do
    if not Items.validId(id) then return false, 'itemOrder[' .. i .. '] must be a lowercase registry ID' end
    if seen[id] then return false, 'itemOrder[' .. i .. '] duplicates ' .. id end
    seen[id] = true
  end
  return true
end

function Items.validate(rows, fromJSON)
  local n = count(rows, 16, fromJSON)
  if not n or n == 0 then return false, 'itemRules must be an array of 1 to 16 rows' end
  local seen = {}
  for i = 1, n do
    local row, path = rows[i], 'itemRules[' .. i .. ']'
    local ok, err = object(row, rowKeys, path)
    if not ok then return false, err end
    if seen[row.itemId] then return false, path .. '.itemId duplicates ' .. row.itemId end
    seen[row.itemId] = true
    path = path .. ' (' .. row.itemId .. ')'
    if type(row.enabled) ~= 'boolean' then return false, path .. '.enabled must be a boolean' end
    for _, key in ipairs(counters) do
      if not Items.validCount(row[key]) then return false, path .. '.' .. key .. ' must be an integer from 0 to 2147483647' end
    end
    if (row.refillBelow ~= 0 or row.refillTo ~= 0) and not (row.refillBelow > 0 and row.refillBelow < row.refillTo) then
      return false, path .. '.refillBelow and refillTo must both be zero or satisfy 1 <= refillBelow < refillTo'
    end
    if row.match ~= 'all' and row.match ~= 'any' then return false, path .. '.match must be all or any' end
    local size = count(row.conditions, 4, fromJSON)
    if not size then return false, path .. '.conditions must be an array of 0 to 4 conditions' end
    for j = 1, size do
      ok, err = validateCondition(row.conditions[j], path .. '.conditions[' .. j .. ']')
      if not ok then return false, err end
    end
  end
  return true
end

-- Use only on validated rows. Never share the sentinel with runtime state:
-- os.queueEvent, transaction staging and textutils.serialize lose its identity.
function Items.copy(rows, encoding)
  local result = {}
  for i, row in ipairs(rows) do
    local r = {}
    for k, v in pairs(row) do r[k] = v end
    if #row.conditions == 0 then
      if encoding and textutils then
        r.conditions = assert(textutils.empty_json_array, 'CC JSON empty array support required')
      else
        r.conditions = {}
      end
    else
      r.conditions = {}
      for j, c in ipairs(row.conditions) do
        r.conditions[j] = {side=c.side, itemId=c.itemId, op=c.op, value=c.value}
      end
    end
    result[i] = r
  end
  return result
end

-- Both tables have already passed the strict schema. A structurally valid
-- JSON document can still lose an entire policy, reorder rows or replace a
-- non-empty list with [], so compare with the runtime intent before promotion.
function Items.same(a, b)
  if a == b then return true end
  if not a or not b or #a ~= #b then return false end
  for i, row in ipairs(a) do
    local other = b[i]
    for key in pairs(rowKeys) do
      if key ~= 'conditions' and row[key] ~= other[key] then return false end
    end
    if #row.conditions ~= #other.conditions then return false end
    for j, c in ipairs(row.conditions) do
      for key in pairs(conditionKeys) do
        if c[key] ~= other.conditions[j][key] then return false end
      end
    end
  end
  return true
end

return Items
                                                                  	 	  
