-- Run on a real CC:T computer (Cobalt) before/after deploying M6.2.2.4.4.
-- Writes exact serializer behavior for sparse and contiguous delta arrays.
local path = 'sigils-probe-json.txt'
local file = fs.open(path, 'w')
if not file then error('Cannot create ' .. path) end
local function write(label, value)
  file.writeLine(label .. ' ' .. textutils.serializeJSON(value))
end
write('A_sparse_edit', { nil, 'new' })
write('B_sparse_delete', { nil, 0, 0 })
write('C_add', { 'new' })
write('D_edit', { 'old', 'new' })
write('E_delete', { 'old', 0, 0 })
write('F_empty', {})
file.close()
print('[SIGILS] Wrote ' .. path .. '; inspect exact A-F output before interpreting delta compatibility.')
