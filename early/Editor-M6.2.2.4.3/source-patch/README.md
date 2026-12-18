# SIGILS M6.2.2.4.3 — PeriphDel scope 异常保护修复

## 修复内容
- `collectPeriphDelScope()` 对 Group、Slot、Machine、Pipe 的结构进行显式校验。
- 对无法可靠计算影响范围的历史异常结构返回错误，不再继续删除。
- `controller.lua#collectScope()` 使用 `pcall` 保护影响范围收集。
- 单条请求与 BatchRequest 均在 scope 收集失败时拒绝请求，不保存、不提交、不发送成功确认。
- 新增异常结构单元测试与控制器拒绝路径测试。

## 保持不变
- 不修改 PeriphAdd ID 冲突保护。
- 不修改 PeriphDel 正常级联删除语义。
- 不做历史数据自动清理。
- 不修改 WebSocket 协议、Factory 持久化格式或部署配置。

## 测试说明
本补丁增加了 4 个 BatchValidation 异常结构断言，以及 2 个 Controller 单条/批量拒绝用例。
当前交付环境没有 Lua / Cobalt / lupa 运行时，因此本次未声称执行 Lua 测试；请在目标开发环境运行：
- `lua tests/batchValidation.test.lua`
- `lua tests/controllerBatch.test.lua`

并继续执行原有 Web Vitest、类型检查和构建回归。
