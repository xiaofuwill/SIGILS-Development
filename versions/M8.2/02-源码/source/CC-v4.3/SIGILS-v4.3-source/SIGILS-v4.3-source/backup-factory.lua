---backup-factory.lua - Manual factory backup
---
---Run once to copy the current factory-v2.json to factory-v2.json.bak.
---Only a single backup is kept, and a corrupt factory-v2.json will never
---overwrite the existing backup.
---
---Run from the same working directory used to launch SIGILS:
---  .sigils/backup-factory

local Factory = require('sigils.factory')

local backedUp = Factory.backupFactory()

if backedUp then
  print("[SIGILS-BACKUP] Done: factory-v2.json -> factory-v2.json.bak")
else
  print("[SIGILS-BACKUP] V2 backup not refreshed. Inspect the files before retrying.")
  print("[SIGILS-BACKUP] Startup checks factory-v2.json.bak automatically if factory-v2.json is missing or corrupt.")
end
