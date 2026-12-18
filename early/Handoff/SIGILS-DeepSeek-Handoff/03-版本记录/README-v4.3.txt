SIGILS v4.3 - Create 6.0.8 Package Transport
============================================

Baseline: user-provided SIGILS v4.2 Create package filtering package.
Target: Minecraft 1.20.1 Forge, CC:Tweaked, Create 6.0.8 Fix.

Changes
-------
1. Adds a dedicated package transport dispatcher for Create ComputerCraft
   peripherals. It detects `Create_Packager` and `Create_Repackager` by their
   peripheral types and avoids treating them as ordinary inventories.
2. Uses the Create 6.0.8 APIs:
   - Packager source -> destination: `pushPackage(toName, toSlot)`.
   - Ordinary inventory -> Packager: destination `pullPackage(fromName, fromSlot)`.
   - Re-Packager -> Packager: destination `pullPackage(fromName, 1)`.
   - Packager -> Re-Packager: source `pushPackage(toName, toSlot)`.
3. Reads a Packager/Re-Packager's currently held package through `getPackage()`
   and its documented `getAddress()` method. PackageLuaObject instances are
   never retained in a cache.
4. For packages stored in ordinary inventories, reads the address from
   `getItemDetail()` only when the `list()` entry is a Create package. Caches
   only the address string, keyed by peripheral generation, slot, item name,
   NBT hash, and count. The cache is bounded to 512 entries.
5. Invalidates peripheral observations after successful movement or API
   failures. Missing methods and unsupported endpoint directions are not
   replaced with unsafe generic `pushItems()` calls.
6. Leaves WebSocket messages, factory.json, filter syntax, and config fields
   unchanged. Existing `#`, `!#`, `addr:`, glob and `?` semantics are preserved.

Important API limitations
-------------------------
- Create 6.0.8 Fix's RepackagerPeripheral does not expose pushPackage() or
  pullPackage(). It can be a source for a Packager destination because that
  Packager's pullPackage() extracts from the Re-Packager's Forge item-handler
  capability. A Re-Packager cannot be sent directly to an ordinary inventory
  through a dedicated Re-Packager API.
- An ordinary inventory cannot pull a package into a Re-Packager through the
  documented peripheral API. A Packager can push a package into a Re-Packager.
- A package is only moved when Create's item handler accepts it. Animation,
  held-box state, and destination capacity may cause a zero-move result.
- Sending a package into a normal Packager invokes that Packager's normal
  unwrap behavior; it is not a transparent package relay. A Re-Packager is the
  endpoint intended to hold/repackage incoming packages.
- The package dispatcher treats a pipe connected to a Create package endpoint
  as a package-transport route. Use dedicated pipes/groups for package routing;
  do not mix unrelated bulk-item routing into the same pipe.

Validation
----------
- Lua 5.4 syntax validation: all deployment Lua files.
- Lua 5.4 mocked package-transport tests: Packager -> ordinary, ordinary ->
  Packager, Re-Packager -> Packager, Packager -> Re-Packager, unsupported
  directions, API error invalidation, address mismatch, and address-cache reuse.
- Not tested in a running Minecraft/Forge/CC:Tweaked/Create world. Real
  peripheral timing, animation behavior, and exact deployed fork integration
  still require an in-game test.
