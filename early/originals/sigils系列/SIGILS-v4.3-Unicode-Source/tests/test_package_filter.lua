local scriptPath = debug.getinfo(1, 'S').source:sub(2)
local workRoot = scriptPath:match('^(.*)/tests/test_package_filter.lua$')
assert(workRoot, 'cannot resolve test root')
package.path = workRoot .. '/.sigils/?.lua;' .. workRoot .. '/.sigils/?/init.lua;' .. package.path

local Glob = require('sigils.glob')
local Filter = require('sigils.filter')

local function expectGlob(address, pattern, expected, label)
  local matcher, err = Glob.compile(pattern)
  assert(matcher, label .. ': compile failed: ' .. tostring(err))
  assert(matcher(address) == expected, label .. ': unexpected result')
end

-- Create-style Glob syntax, including whole-string matching.
expectGlob('Warehouse', 'Warehouse', true, 'literal')
expectGlob('Warehouse-East', 'Warehouse*', true, 'star suffix')
expectGlob('Warehouse', 'Ware?ouse', true, 'single-character wildcard')
expectGlob('Warehouses', 'Warehouse', false, 'anchored literal')
expectGlob('A2C', 'A[0-9]C', true, 'character range')
expectGlob('AEC', 'A[!BCD]C', true, 'negative character set')
expectGlob('ABC', 'A[!BCD]C', false, 'negative character set exclusion')
expectGlob('Factory-East', 'Factory-{East,West}', true, 'brace alternatives')
expectGlob('Factory-West', 'Factory-{East,West}', true, 'second brace alternative')
expectGlob('Factory-North', 'Factory-{East,West}', false, 'brace alternative rejection')
expectGlob('Literal*Star', 'Literal\\*Star', true, 'escaped wildcard')
expectGlob('主仓库-甲', '主仓库-?', true, 'unicode single-character wildcard')
expectGlob('仓库甲', '仓库*', true, 'unicode star')
expectGlob('A/B/C', 'A*', true, 'star includes separators')

local invalidPatterns = {'', '[', '[!]', '[z-a]', '{A,B', 'A}', 'A\\'}
for _, pattern in ipairs(invalidPatterns) do
  local matcher = Glob.compile(pattern)
  assert(matcher == nil, 'invalid pattern should fail compilation: ' .. pattern)
end

local function package(address)
  return {
    name = 'create:cardboard_package_12x10',
    count = 1,
    nbt = 'opaque-nbt-hash',
    package = {
      getAddress = function() return address end,
    },
  }
end

local warehouse = package('Warehouse-East')
local factory = package('Factory-West')
local blank = package('')
local ordinaryItem = {name = 'minecraft:stone', count = 64, nbt = 'Warehouse-East'}

local function matches(expression, item)
  return Filter.getFilterFn(expression)(item)
end

-- Whitelist / blacklist and Create's symmetric matching.
assert(matches('#Warehouse*', warehouse), 'address whitelist should match')
assert(not matches('#Warehouse*', factory), 'address whitelist should reject other address')
assert(not matches('#warehouse*', warehouse), 'Create address matching is case-sensitive')
assert(matches('!#Warehouse*', factory), 'address blacklist should allow other package addresses')
assert(not matches('!#Warehouse*', warehouse), 'address blacklist should reject matching address')
assert(matches('#*', warehouse), 'wildcard whitelist should match any address')
assert(matches('#*', blank), 'Create wildcard address should match blank package address')
assert(matches('#', blank), 'empty address selector should match packages with blank addresses')
assert(not matches('!#', blank), 'negated empty address selector should reject blank addresses')
assert(matches('#\" \"', package('  ')), 'whitespace-only address selector should follow Create blank-address semantics')
assert(matches('#Warehouse-East', package('Warehouse-*')), 'Create matching is symmetric')
assert(not matches('#Warehouse-East', package('Other-*')), 'symmetric matching still rejects unrelated patterns')
assert(not matches('#Warehouse*', package('Warehouse[')), 'malformed package-side glob must fail closed')
assert(matches('#Warehouse*', ordinaryItem) == false, 'positive address filter rejects non-package items')
assert(matches('!#Warehouse*', ordinaryItem), 'negated address filter follows general filter negation')
local unreadablePackage = {name = 'create:cardboard_package_12x10', package = {getAddress = function() error('unavailable') end}}
assert(not matches('!#Warehouse*', unreadablePackage), 'unreadable package address must fail closed in blacklist mode')
assert(not matches('!#Warehouse*', {name = 'create:cardboard_package_12x10'}), 'package item without its Create package object is unknown, not a safe blacklist pass')
assert(not matches('!#Warehouse*', {name = 'create:package', tags = {['create:packages'] = true}}), 'package tag without address metadata must fail closed')

-- Quoted/escaped whitespace, OR, AND, and legacy addr: compatibility.
assert(matches('#"Main Warehouse*"', package('Main Warehouse East')), 'quoted address spaces should be preserved')
assert(matches('#Main\\ Warehouse*', package('Main Warehouse East')), 'escaped address spaces should be preserved')
assert(matches('#Warehouse*|#Factory*', factory), 'OR should match either address')
assert(matches('#Warehouse* create:cardboard_package_12x10', warehouse), 'AND should combine address and item-name predicates')
assert(matches('addr:warehouse', warehouse), 'legacy addr: substring filter should remain supported')
assert(not matches('addr:warehouse', factory), 'legacy addr: should reject nonmatching addresses')
assert(not matches('!addr:warehouse', unreadablePackage), 'legacy blacklist must fail closed for unreadable package metadata')

-- ASCII Unicode escapes allow CJK package addresses through web editors
-- that cannot display or reliably input Chinese glyphs.
assert(matches('#\\u4E2D\\u6587', package('中文')), 'Unicode escape should decode 中文')
assert(matches('#\\u5165\\u5E93', package('入库')), 'Unicode escape should decode 入库')
assert(not matches('#\\u4E2D\\u6587', package('入库')), 'different Unicode escapes must remain distinct')
assert(matches('#\\u{5165}\\u{5E93}', package('入库')), 'braced Unicode escapes should decode')
assert(matches('#\\U00004E2D\\U00006587', package('中文')), '8-digit Unicode escapes should decode')
assert(matches('#\\uD83D\\uDE80', package('🚀')), 'UTF-16 surrogate pair should decode')
assert(not matches('#\\uD800', package('中文')), 'unpaired surrogate should fail closed')

-- Invalid patterns fail closed, even under negation.
assert(not matches('#[', warehouse), 'invalid positive glob must fail closed')
assert(not matches('!#[', warehouse), 'invalid negative glob must fail closed')
assert(not matches('#', warehouse), 'empty address selector must not match nonblank addresses')

-- Create package object's snapshot address property is accepted when no method exists.
assert(matches('#Depot*', {name = 'create:package', package = {address = 'Depot-1'}}),
  'package object address property should be accepted')

-- NBT hashes and display names must never be mistaken for package addresses.
assert(not matches('#opaque*', {name = 'create:package', nbt = 'opaque-hash', displayName = 'opaque'}),
  'address matching must not inspect opaque NBT hash or display name')

print('package filter tests: PASS')
