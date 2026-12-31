-- SIGILS Local 1.2.1 / CraftOS boot
if fs.exists("/.sigils-install-1.1") then
  printError("SIGILS: incomplete install. Check backup.")
  return false
end
if not fs.exists("/.sigils/local-1.1.ok") or not fs.exists("/sigils.lua") then
  print("Run: sigils-local-packager unpack")
  return false
end
return shell.run("/sigils.lua")
           	 			
