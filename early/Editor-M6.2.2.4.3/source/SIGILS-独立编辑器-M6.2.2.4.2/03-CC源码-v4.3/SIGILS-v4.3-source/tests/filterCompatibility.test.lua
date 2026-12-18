local Filter = require('sigils.filter')
local packageA = { name = 'create:cardboard_package', package = { address = 'A' } }
local packageB = { name = 'create:cardboard_package', package = { address = 'B' } }
local packageBlank = { name = 'create:cardboard_package', package = { address = '' } }
assert(Filter.getFilterFn('#A')(packageA))
assert(not Filter.getFilterFn('#A')(packageB))
assert(Filter.getFilterFn('!#A')(packageB))
assert(Filter.getFilterFn('#')(packageBlank))
assert(Filter.getFilterFn('#?')(packageA))
assert(Filter.getFilterFn('addr:a')(packageA))
print('filter compatibility tests: 6 passed')
