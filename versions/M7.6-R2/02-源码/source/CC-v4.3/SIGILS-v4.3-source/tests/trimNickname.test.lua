-- Pure-Lua tests for the RFC section 2.1 trimNickname helper.
-- Run outside Minecraft with the repository test runner:
--   python _run_lua_tests.py
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
os.epoch = os.epoch or function() return 1750000000000 end
os.clock = os.clock or function() return 0 end

local Utils = require('sigils.utils')
local trim = Utils.trimNickname

local passed = 0
local function eq(actual, expected, label)
  if actual ~= expected then
    error((label or '') .. ': expected ' .. tostring(expected) .. ', got ' .. tostring(actual), 2)
  end
  passed = passed + 1
end

eq(trim(nil), nil, 'nil stays nil')
eq(trim(''), '', 'empty stays empty')
eq(trim(' '), '', 'single space')
eq(trim('\9'), '', 'single tab')
eq(trim('\10\11\12\13'), '', 'LF VT FF CR')
eq(trim(' \9\10\11\12\13 '), '', 'six bytes plus spaces')
eq(trim(' Inventory '), 'Inventory', 'ASCII trim both ends')
eq(trim('Inventory'), 'Inventory', 'unchanged')
eq(trim('Main Inventory'), 'Main Inventory', 'inner space kept')
eq(trim('\194\160Inventory'), '\194\160Inventory', 'U+00A0 kept')
eq(trim('\227\128\128Inventory'), '\227\128\128Inventory', 'U+3000 kept')
eq(trim(' \194\160Inventory '), '\194\160Inventory', 'U+00A0 kept after ASCII trim')
eq(trim(' \227\128\128Inventory\t'), '\227\128\128Inventory', 'U+3000 kept after ASCII trim')
eq(trim(42), nil, 'non-string -> nil')

print('trimNickname.test.lua passed=' .. passed)
