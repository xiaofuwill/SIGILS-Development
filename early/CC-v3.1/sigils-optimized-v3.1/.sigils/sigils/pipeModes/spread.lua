---Get the amount of items from the origin item stack that can be moved to the
---destination item stack.
---@param originStack table ItemDetail of the origin item stack
---@param destStack table ItemDetail of the destination item stack
---@param destItemLimit table Item limit of the destination item stack
---@return number Number Number of items that can be moved. 0 if destination full or unstackable.
local function getAmountStackable(originStack, destStack, destItemLimit)
  local isCompatibleItem = (
    destStack.name == originStack.name and
    destStack.nbt == originStack.nbt and  -- NBT must match for stacking
    destStack.durability == nil
  )

  if isCompatibleItem then
    return math.min(destStack.maxCount - destStack.count, originStack.count, destItemLimit)
  else
    return 0
  end
end

---Get the transfer orders needed to spread items from the origin inventory throughout
---the destination inventory.
---
---This emulates the spreading behavior of Minecraft. For instance, if you drag
---a stack of items in your cursor into several slots on a chest, the stack is
---divided evenly, and each portion is added to the destination slots.
---The remainder stays in the origin slot.
---
---@param origin Group Origin group to transfer from
---@param destination Group Destination group to transfer to
---@param inventoryInfo table Inventory detail and item limit cache
---@param filter function Filter function that accepts the result of inventory.getItemDetail()
---@return TransferOrder[] transferOrders List of transfer orders
local function getTransferOrders (origin, destination, inventoryInfo, filter)
  local orders = {}
  local destAllSlots = destination.slots

  local matchingOriginSlots = inventoryInfo:GetSlotsWithMatchingItems(origin, filter)

  for _, originSlot in pairs(matchingOriginSlots) do
    local originStack = inventoryInfo:GetItemDetail(originSlot)
    if originStack and originStack.count > 0 then
      local toTransfer = originStack.count

      -- Find all destination slots that can accept this item
      local availableDestSlots = {}
      for _, destSlot in ipairs(destAllSlots) do
        local destStack = inventoryInfo:GetItemDetail(destSlot)
        local destItemLimit = inventoryInfo:GetItemLimit(destSlot)

        if destStack == nil then
          -- Empty slot can always accept items (up to its limit)
          table.insert(availableDestSlots, destSlot)
        else
          local stackable = getAmountStackable(originStack, destStack, destItemLimit)
          if stackable > 0 then
            table.insert(availableDestSlots, destSlot)
          end
        end
      end

      local numAvailableSlots = #availableDestSlots
      if numAvailableSlots > 0 then
        -- Calculate how many items to try to send to each slot
        local transferAmount = math.floor(toTransfer / numAvailableSlots)
        if transferAmount == 0 then
          transferAmount = 1
        end

        local remainingToTransfer = toTransfer

        for _, destSlot in ipairs(availableDestSlots) do
          if remainingToTransfer <= 0 then break end

          local destStack = inventoryInfo:GetItemDetail(destSlot)
          local destItemLimit = inventoryInfo:GetItemLimit(destSlot)

          local actualTransfer = transferAmount
          if destStack ~= nil then
            actualTransfer = math.min(
              getAmountStackable(originStack, destStack, destItemLimit),
              transferAmount,
              remainingToTransfer
            )
          else
            actualTransfer = math.min(transferAmount, remainingToTransfer, destItemLimit)
          end

          if actualTransfer > 0 then
            table.insert(orders, {from=originSlot, to=destSlot, limit=actualTransfer})
            remainingToTransfer = remainingToTransfer - actualTransfer
          end
        end
      end
    end
  end

  return orders
end

return {
  getTransferOrders = getTransferOrders,
}
