-- Initialize random seed once at module load time
-- Calling math.randomseed every time would reset the sequence and produce
-- identical results if called within the same millisecond
math.randomseed(os.epoch('utc') + os.clock() * 1000)

---Generate a random string of some length
---@param length number Length of string
---@return string res Random string
local function randomString (length)
	local res = ""
	for i = 1, length do
		res = res .. string.char(math.random(65, 90))
	end
	return res
end

---Convert a relative to absolute path
---@param relativePath string Relative path
---@return string absolutePath Absolute path
local function absolutePathTo (relativePath)
  return '/' .. shell.dir() .. '/' .. relativePath
end

---Reverse a list in-place
---@param tbl table List to reverse
local function reverse(tbl)
  for i=1, math.floor(#tbl / 2) do
    local tmp = tbl[i]
    tbl[i] = tbl[#tbl - i + 1]
    tbl[#tbl - i + 1] = tmp
  end
end

---Shallow copy a table
---@param tbl table Table to copy
---@return table t2 Shallow copy of table
local function shallowCopy (tbl)
	local t2 = {}
  if tbl == nil then return t2 end
  for k,v in pairs(tbl) do
    t2[k] = v
  end
  return t2
end

local function concatArrays (...)
  local arrays = {...} -- in some versions of CC, arg is overwritten by the program's args
  local t = {}

  for i = 1, #arrays do
      local array = arrays[i]
      if (type(array) == "table") then
          for j = 1, #array do
              t[#t+1] = array[j]
          end
      else
          t[#t+1] = array
      end
  end

  return t
end

---Deep copy / freeze a table by serializing and deserializing
---WARNING: This is expensive and does not yield. Use shallowCopy where possible.
---@param tbl table Table to deep copy
---@return table frozen Deep copy of table
local function freezeTable (tbl)
  return textutils.unserialize(textutils.serialize(tbl))
end

---Check if a table is empty
---@param tbl table Table to check
---@return boolean isEmpty True if table has no keys
local function tableIsEmpty(tbl)
  for _ in pairs(tbl) do
    return false
  end
  return true
end

---Get the number of keys in a table (works for non-array tables too)
---@param tbl table Table to count
---@return number count Number of keys
local function tableCount(tbl)
  local count = 0
  for _ in pairs(tbl) do
    count = count + 1
  end
  return count
end

return {
  randomString = randomString,
	absolutePathTo = absolutePathTo,
	reverse = reverse,
  shallowCopy = shallowCopy,
  concatArrays = concatArrays,
  freezeTable = freezeTable,
  tableIsEmpty = tableIsEmpty,
  tableCount = tableCount,
}
