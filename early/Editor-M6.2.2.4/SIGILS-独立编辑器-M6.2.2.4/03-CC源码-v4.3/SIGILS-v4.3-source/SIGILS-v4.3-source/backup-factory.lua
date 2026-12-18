---backup-factory.lua - Manual factory backup
---
---Run once to copy the current factory.json to factory.json.bak.
---Only a single backup is kept, and a corrupt factory.json will never
---overwrite the existing backup.
---
---Usage (from the computer terminal):
---  cd .sigils
---  backup-factory

local Factory = require('sigils.factory')

local backedUp = Factory.backupFactory()

if backedUp then
  print("[SIGILS-BACKUP] Done: factory.json -> factory.json.bak")
else
  print("[SIGILS-BACKUP] factory.json is missing or corrupt, factory.json.bak left untouched.")
  print("[SIGILS-BACKUP] To restore from backup: fs.copy('factory.json.bak', 'factory.json')")
end
