---machineMergePlan.lua: pure planning for MachineMerge.
---
---One fold/transfer decision algorithm shared by factory.machineMerge (which
---applies it) and BatchValidation (which rejects slotKey conflicts before the
---handler runs). Pure Lua; it reads the Factory tables and has no CC API or
---module-load dependencies, so batchValidation tests can load it standalone.
local Nickname = require('sigils.nickname')

local MachineMergePlan = {}

local function shallowCopy (tbl)
  local copied = {}
  for key, value in pairs(tbl or {}) do copied[key] = value end
  return copied
end

---Copy one slot record. The plan's grown slot list must not reuse the slot
---tables that still live in the host group (oldSlots) or in the incoming group
---that groupDel removes (oldGroup.slots): CC's textutils.serialize rejects a
---table graph where the same table object appears twice, and controller.lua
---freezes every confirmation diff with it before saving.
local function copySlot (slot)
  local copied = {}
  for key, value in pairs(slot or {}) do copied[key] = value end
  return copied
end

---Does any pipe reference this group? A container that pipes hang off must not
---be dissolved, because groupDel would take its pipes with it.
local function groupHasPipes (factory, groupId)
  for _, pipe in pairs(factory.pipes or {}) do
    if pipe.from == groupId or pipe.to == groupId then return true end
  end
  return false
end

---RFC section 2.1 identity key from the shared six-byte trim rule.
---nil means the container has no nickname and must be transferred.
local function normalizedNickname (group)
  local nickname = group and group.nickname
  local trimmed = Nickname.trim(nickname)
  if trimmed == nil or trimmed == '' then return nil end
  return trimmed
end

---Pick the group on `machine` that an incoming group may be folded into:
---same trimmed nickname, same fluid kind. The host may already have pipes: it
---keeps its identity, so those pipes survive the fold.
local function findHostGroup (factory, machine, incoming)
  local nickname = normalizedNickname(incoming)
  if nickname == nil then return nil end
  for _, groupId in ipairs(machine.groups or {}) do
    local candidate = factory.groups[groupId]
    if candidate
      and normalizedNickname(candidate) == nickname
      and (candidate.fluid == true) == (incoming.fluid == true)
      -- The host survives the fold, so its own pipes stay valid and do not block
      -- folding. The incoming card is deleted, and groupDel cascades into that
      -- card's pipes, so an incoming card with pipes must not be folded.
      and not groupHasPipes(factory, incoming.id) then
      return groupId
    end
  end
  return nil
end

---Build the RFC section 3 MergePlan for source -> target without mutating.
---@param factory table
---@param sourceMachineId string
---@param targetMachineId string
---@return table plan
function MachineMergePlan.plan (factory, sourceMachineId, targetMachineId)
  local source = factory.machines[sourceMachineId]
  local target = factory.machines[targetMachineId]

  local plan = {
    entries = {},
    hostAppends = {},
    hostOrder = {},
    hostSlots = {},
    transferred = {},
    deletedGroups = {},
    expectedPipeDelta = 0,
  }
  plan.mergedGroups = shallowCopy(target.groups)
  local hostAppendByGroup = {}

  for _, groupId in ipairs(source.groups or {}) do
    local incoming = factory.groups[groupId]
    local hostGroupId = incoming and findHostGroup(factory, target, incoming) or nil
    local entry = {
      groupId = groupId,
      disposition = hostGroupId and 'FOLDED' or 'TRANSFERRED',
      hostGroupId = hostGroupId,
    }
    plan.entries[#plan.entries + 1] = entry

    if hostGroupId == nil then
      plan.transferred[#plan.transferred + 1] = groupId
      plan.mergedGroups[#plan.mergedGroups + 1] = groupId
    else
      plan.deletedGroups[#plan.deletedGroups + 1] = groupId
      if plan.hostSlots[hostGroupId] == nil then
        local copiedSlots = {}
        for index, slot in ipairs(factory.groups[hostGroupId].slots or {}) do
          copiedSlots[index] = copySlot(slot)
        end
        plan.hostSlots[hostGroupId] = copiedSlots
        plan.hostOrder[#plan.hostOrder + 1] = hostGroupId
        hostAppendByGroup[hostGroupId] = { hostGroupId = hostGroupId, groupIds = {} }
        plan.hostAppends[#plan.hostAppends + 1] = hostAppendByGroup[hostGroupId]
      end
      local appended = 0
      for _, slot in ipairs(incoming.slots or {}) do
        local slots = plan.hostSlots[hostGroupId]
        slots[#slots + 1] = copySlot(slot)
        appended = appended + 1
      end
      entry.appendedSlots = appended
      local hostAppend = hostAppendByGroup[hostGroupId]
      hostAppend.groupIds[#hostAppend.groupIds + 1] = groupId
    end
  end

  return plan
end

return MachineMergePlan                       	  	 
