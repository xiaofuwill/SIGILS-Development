-- Run from the CC root with: sigils
local was = shell.dir()
shell.setDir('')
local ok, result = pcall(shell.run, '/.sigils/sigils.lua')
shell.setDir(was)
if not ok then error(result,0) end
return result
                                                 		
