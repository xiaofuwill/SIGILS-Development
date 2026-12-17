-- Portable SIGILS v3.1 packer.
-- Works with ComputerCraft Lua and standard Lua 5.4 on Windows/Linux.
--
-- Usage:
--   lua sigils-v4.3-packager.lua pack [source] [package]
--   lua sigils-v4.3-packager.lua unpack [package] [destination]

local PACKAGE_FORMAT = "SIGILS-V4.0-PACKAGE-2"
local isComputerCraft = type(fs) == "table"
local isWindows = type(package) == "table" and type(package.config) == "string" and package.config:sub(1, 1) == "\\"

local function fail(message)
  error(message, 0)
end

local function normalize(path)
  path = string.gsub(path, "\\", "/")
  path = string.gsub(path, "/+$", "")
  return path == "" and "." or path
end

local function shellQuote(path)
  if isWindows then
    return '"' .. string.gsub(path, '"', '""') .. '"'
  end
  return "'" .. string.gsub(path, "'", "'\\''") .. "'"
end

local function readFile(path)
  local handle = isComputerCraft and fs.open(path, "r") or io.open(path, "rb")
  if not handle then
    fail("Cannot read file: " .. path)
  end
  local content = isComputerCraft and handle.readAll() or handle:read("*a")
  if isComputerCraft then
    handle.close()
  else
    handle:close()
  end
  return content
end

local function makeDir(path)
  if path == "" or path == "." then
    return
  end
  if isComputerCraft then
    fs.makeDir(path)
  else
    local command = isWindows and ("mkdir " .. shellQuote(path) .. " >nul 2>nul")
      or ("mkdir -p " .. shellQuote(path) .. " >/dev/null 2>&1")
    os.execute(command)
  end
end

local function writeFile(path, content)
  local parent = isComputerCraft and fs.getDir(path)
    or string.match(path, "^(.*)[/\\][^/\\]+$") or "."
  makeDir(parent)

  local handle = isComputerCraft and fs.open(path, "w") or io.open(path, "wb")
  if not handle then
    fail("Cannot write file: " .. path)
  end
  if isComputerCraft then
    handle.write(content)
  else
    handle:write(content)
  end
  if isComputerCraft then
    handle.close()
  else
    handle:close()
  end
end

local function encode(value)
  return (string.gsub(value, ".", function(byte)
    return string.format("%02X", string.byte(byte))
  end))
end

local function decode(value)
  if string.len(value) % 2 ~= 0 or string.match(value, "[^%x]") then
    fail("Package contains invalid encoded data")
  end
  return (string.gsub(value, "%x%x", function(pair)
    return string.char(tonumber(pair, 16))
  end))
end

local function collectFiles(root)
  local files = {}
  if isComputerCraft then
    local function collect(current, relativeDirectory)
      local entries = fs.list(current)
      table.sort(entries)
      for _, entry in ipairs(entries) do
        local path = fs.combine(current, entry)
        local relative = relativeDirectory == "" and entry or fs.combine(relativeDirectory, entry)
        if fs.isDir(path) then
          collect(path, relative)
        else
          table.insert(files, { path = normalize(relative), content = readFile(path) })
        end
      end
    end
    collect(root, "")
    return files
  end

  local command = isWindows
    and ("dir /b /s /a-d " .. shellQuote(root))
    or ("find " .. shellQuote(root) .. " -type f -print")
  local listing = io.popen(command, "r")
  if not listing then
    fail("Cannot list source directory: " .. root)
  end

  local normalizedRoot = normalize(root)
  for rawPath in listing:lines() do
    local path = normalize(rawPath)
    local prefix = normalizedRoot .. "/"
    if string.sub(path, 1, string.len(prefix)) ~= prefix then
      fail("Cannot calculate relative path for: " .. path)
    end
    table.insert(files, {
      path = string.sub(path, string.len(prefix) + 1),
      content = readFile(rawPath),
    })
  end
  listing:close()
  table.sort(files, function(left, right) return left.path < right.path end)
  return files
end

local function isSafeRelativePath(path)
  path = normalize(path)
  if path == "." or string.sub(path, 1, 1) == "/" or string.match(path, "^%a:/") then
    return false
  end
  for part in string.gmatch(path, "[^/]+") do
    if part == ".." or part == "" then
      return false
    end
  end
  return true
end

local function packageExists(path)
  if isComputerCraft then
    return fs.exists(path) and not fs.isDir(path)
  end
  local handle = io.open(path, "rb")
  if handle then
    handle:close()
    return true
  end
  return false
end

local function pack(source, packagePath)
  source = normalize(source)
  if isComputerCraft and (not fs.exists(source) or not fs.isDir(source)) then
    fail("Source directory does not exist: " .. source)
  end
  local files = collectFiles(source)
  if #files == 0 then
    fail("Source directory is empty: " .. source)
  end

  local lines = { PACKAGE_FORMAT, "FILES\t" .. tostring(#files) }
  for _, file in ipairs(files) do
    table.insert(lines, "FILE\t" .. encode(file.path) .. "\t" .. encode(file.content))
  end
  writeFile(packagePath, table.concat(lines, "\n") .. "\n")
  print("Packed " .. #files .. " files into " .. packagePath)
end

local function unpackPackage(packagePath, destination)
  if not packageExists(packagePath) then
    fail("Package file does not exist: " .. packagePath)
  end

  local lines = {}
  for line in string.gmatch(readFile(packagePath), "[^\n]+") do
    table.insert(lines, line)
  end
  if lines[1] ~= PACKAGE_FORMAT then
    fail("Invalid or unsupported SIGILS package: " .. packagePath)
  end
  local expectedCount = tonumber(string.match(lines[2] or "", "^FILES\t(%d+)$"))
  if not expectedCount or #lines - 2 ~= expectedCount then
    fail("Package file count is invalid")
  end

  destination = normalize(destination)
  if isComputerCraft and fs.exists(destination) and not fs.isDir(destination) then
    fail("Destination is not a directory: " .. destination)
  end
  makeDir(destination)

  for index = 3, #lines do
    local pathData, contentData = string.match(lines[index], "^FILE\t([^\t]+)\t(.*)$")
    if not pathData or not contentData then
      fail("Package contains an invalid file entry")
    end
    local relative = decode(pathData)
    if not isSafeRelativePath(relative) then
      fail("Package contains an unsafe path: " .. relative)
    end
    local output = isComputerCraft and fs.combine(destination, relative)
      or destination .. "/" .. relative
    writeFile(output, decode(contentData))
  end
  print("Restored " .. expectedCount .. " files to " .. destination)
end

local function usage()
  local program = isComputerCraft and shell.getRunningProgram() or arg[0] or "sigils-v3-packager.lua"
  print("SIGILS v4.3 packager")
  print("Usage:")
  print("  " .. program .. " pack [source] [package]")
  print("  " .. program .. " unpack [package] [destination]")
end

local command = ...
if command == "pack" then
  local defaultSource = isComputerCraft and ".sigils" or "sigils-v4.3/.sigils"
  pack(select(2, ...) or defaultSource, select(3, ...) or "sigils-v4.3.pkg")
elseif command == "unpack" or command == "restore" then
  unpackPackage(select(2, ...) or "sigils-v4.3.pkg", select(3, ...) or ".sigils")
else
  usage()
end
