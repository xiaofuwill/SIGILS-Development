# M6.2.2 Lua 测试记录

**日期：** 2026-11-12
**执行环境：** Windows + Python `lupa`（Lua 5.5 解释器），**不是** CC:Tweaked
**执行目录：** `sigils-v4.3-source/`

## 1. Batch 校验（纯 Lua）

命令：

```powershell
python -c "from lupa import LuaRuntime; lua=LuaRuntime(); lua.execute(open('tests/batchValidation.test.lua',encoding='utf-8').read())"
```

结果：

```text
batch validation tests: 18 passed
```

覆盖：非 table / 空数组 / 稀疏数组 / 字符串 key / 小数 key / 未知类型 / 读请求混入 batch / 缺必需字段 / 非法槽位 / 可选字段类型。

## 2. 控制器时序（stub Factory）

命令：

```powershell
python -c "from lupa import LuaRuntime; lua=LuaRuntime(); lua.execute(open('tests/controllerBatch.test.lua',encoding='utf-8').read())"
```

结果：

```text
controller batch tests: 7 passed
```

覆盖：

1. 两个子请求按数组顺序执行，一次保存；
2. 未知子请求在 mutation 前拒绝（不保存、不改 Factory）；
3. 缺 `pipeId` 的子请求拒绝；
4. `saveFactory` 抛错：`ok=false`，不提交，后续 mutation / FactoryGet 被 latch 阻断；
5. 第二个子请求执行失败：staged 丢弃，首个 child 不提交，无保存；
6. `saveFactory` 返回 `false`：按失败处理并 latch；
7. 单请求成功顺序为 `save → send`。

## 3. Lua 语法检查

`controller.lua`、`factory.lua`、`batchValidation.lua`、`pipe.lua` 均通过 `loadfile` 编译检查。

## 4. 包完整性

- 源文件：30 个（不含 README）
- 打包：`sigils-v4.3.pkg`
- 回读：用 `sigils-v4.3-packager.lua unpack` 解包到临时目录
- 校验：30 个文件 SHA256 与源码逐一致

## 5. 未执行

- 真实 CC:Tweaked 文件系统错误（`fs.open` 失败、写入中断、close 失败）
- 真实 Minecraft / CC:T / Create 运行时
- 响应发送失败（P07）
- 断电 / 进程被杀后的恢复

以上均未执行，不得视为通过。
