# SIGILS M8.3 · 第一轮接口契约（普通物品独立管）

2026-12-18 · [实际收发](../03-测试与验收/r1-wire-samples.json) · [验收](../03-测试与验收/第一轮验收.md) · [下一轮交接](../M8.3-第一轮交接.md)

## 1. 会话

继续使用 V2 分帧。SessionCreate、SessionRejoin、SessionJoin、FactoryGet 请求和成功响应都要有三个顶层整数：

~~~json
{"type":"FactoryGet","v":2,"reqId":"snapshot-1","stockPolicy":1,"distributionPolicy":1,"itemRules":1}
~~~

**顶层 itemRules:1 是能力，管道内 itemRules 是数组。** 不能相互替代。中继对旧能力关闭 4009。每次加入或重连都先读有效全量快照，再编辑；等待匹配 reqId 的回执。拒绝不发布部分结果；超时、断线、增量不可信时先重新同步核对，不自动重投。多物品配置要求网页、中继、控制器为配套版本，不承诺旧版能读取新档。

## 2. 写入

以下示例将已有普通物品管道 a 切换为规划的双物品模式。它不是创建端点的命令。完整建管批次、失败回滚和增量对照见[真实样例](../03-测试与验收/r1-wire-samples.json)，其中使用较小的铁煤库存与阈值，和四轮账本是两个测试。

~~~json
{
  "v": 2, "type": "PipeEdit", "reqId": "iron-coal", "pipeId": "a",
  "edits": {
    "stockItem": "", "refillBelow": 0, "refillTo": 0, "reserve": 0,
    "limit": 32, "intervalTicks": 0,
    "itemRules": [
      {"itemId":"minecraft:iron_ingot","enabled":true,"refillBelow":16,"refillTo":64,"reserve":128,"limit":24,"match":"all",
       "conditions":[{"side":"target","itemId":"minecraft:coal","op":"ge","value":8}]},
      {"itemId":"minecraft:coal","enabled":true,"refillBelow":8,"refillTo":32,"reserve":32,"limit":16,"match":"all","conditions":[]}
    ]
  }
}
~~~

- PipeAdd.pipe.itemRules 新建；PipeEdit.edits.itemRules **整表替换**，不能把行索引当补丁。省略该字段表示编辑其他属性；仅 PipeEdit 允许传 false 清除。清除后若还要限定物品，必须同批设置旧补货或保留及过滤，否则会回到普通管道规则。删除不是空表、null 或缺字段。BatchRequest 子请求不带 v。
- itemRules 共 1–16 项，顺序有意义。每行全部 8 个字段必填，不接受多余字段、重复 ID 或禁用项里的坏数据。ID 为小写注册名，最多 256 个 ASCII 字符，匹配 `^[a-z0-9_.-]+:[a-z0-9_./-]+$`。enabled 为布尔，行数量字段和条件 value 为 0..2147483647 整数。refillBelow 与 refillTo 必须全零或 0 < 前者 < 后者。旧管道 stockItem 只能为空或省略；管道 refillBelow、refillTo、reserve 只能为 0 或省略。
- 每行 conditions 是 0–4 项数组，空时始终通过，包括 any。每项仅且必须有 side（source 或 target）、itemId、op（lt / le / eq / ne / ge / gt）和 value。允许引用两端容器中未运输的物品。match 为 all 或 any；不支持跨第三方容器、任意表达式或红石。
- 只允许普通物品端点；本轮多物品管不能加入任何分配组，已在组内的管不能保留组籍转成多物品。已保存单物品组的五种模式不受影响。旧 UI 只提示规则数量，禁止多物品管复制、粘贴和单物品补货覆盖。
- 成功回执 ConfirmationResponse.diff 内沿用原有管道差分。对已有管道，规则字段新增、替换、移除分别为 [新表]、[旧表,新表]、[旧表,0,0]；新建或删除整管时随完整管道记录传递。全量及存档中无规则则省略，空条件为 []，不是 {}。前端以应用增量后的最终表比对写入期望。

## 3. 一次调度的结算顺序

1. 沿用优先级、冲突分批与图失败时的串行回退。多物品管只走专用路径；失败也不进入旧单管或组循环。整管间隔以尝试起始时刻计，0 不限，不补跑。单管每轮最多 128 次物理推送，按管共享。
2. 在本轮准备阶段按物理设备去重读取。只计所属槽，按注册 ID 合计各种 NBT；实际选择按原过滤及变体执行。读取失败不视为空仓，端点缺失或不可读则本轮不发。已知列表内不存在的 ID 计 0。来源、目标判断使用本轮开始时的值，不因同轮送煤提前打开铁的条件。
3. 每行独立补货。低于启动值才开始，达到目标即结束（含本次实收补齐）；处在中间区间记住上次状态。条件关闭不会清掉已启动的补货。all 有假即假、全真才真；any 有真即真、全假才假；其余未知。只在真时发货，物理端点不可用优先于逻辑求值。
4. 可发量=min(过滤后该 ID 数量, max(0, 来源该 ID 总数−保留))；再取目标缺口、单项限额、管道剩额的小值。配置 0 表示不限制，运行余额 0 表示本轮用尽。只运启用且列出的 ID。保留不是跨控制器锁。
5. 每轮从游标环形遍历，单行至多进入一次发货。按实收扣管预算，正的部分回执不重投余量；零接收允许尝试下一种，不等于满箱。未知回执只认已确认前缀、停止整管本轮。下轮从第一个有正回执物品的下一行开始；无正回执时正常遍历结束后起点前移一行。公平单位为机会。
6. 配置持久化，时钟、游标、补货状态和计数不入档。移动、改名不重置。行按 itemId 关联，修改行启停、阈值、保留、组合方式或条件重建该行状态；只改单项限量不清累计。切换模式或改端点重建行状态。整管统计周期不一定与行一致，勿强行相加。

## 4. 只读诊断

~~~json
{"v":2,"type":"MonitorGet","reqId":"read-1","groupIds":[],"manual":false,"itemPipeId":"a"}
~~~

itemPipeId 可选，仅指定一条管道。普通摘要请求不下发逐行数据；不存在或已回切的管道不返回 itemDetails。详情不触发设备读取、补货或调度。若 groupIds 非空，原库存摘要仍可按需读取设备。生产监听保留原采样节流。以下为回放中的一行，省略外层信封及另一物品：

~~~json
{"itemId":"minecraft:iron_ingot","source":96,"target":0,"available":16,"reason":"condition","checks":[{"index":1,"value":4,"result":"false"}],"total":0,"recent5":0,"recent60":0}
~~~

MonitorSample.itemDetails 含 pipeId、sampledAtMs、rows；行按保存顺序，atMs 为最近判断时间（若有）。Lab 时钟为模拟时间，不能当日历时间。source / target 是准备时读数；available 已扣保留及过滤，未扣缺口和总额度，不保证接收。checks.index 从 1 开始，value 是实际读数，result 取字符串 true / false / unknown，比较符和阈值取当时配置。无判断时可缺省读数和检查项。计数为确认件数，近 5 秒均速为 recent5 ÷ 5。

| reason | 含义 |
|---|---|
| idle / disabled / interval | 暂无判断、禁用、整管间隔未到；间隔中读数为上次判断 |
| condition / unknown | 条件不成立、组合结果未知 |
| satisfied / reserved / empty / filtered | 未触发或已补齐、保留受限、该物品无库存、过滤无匹配 |
| pipeLimit / pushLimit | 整管件数用尽、物理推送次数上限 |
| pending | 本次发货正在等待回执，不能计作已收 |
| moving / partial / blocked | 已确认、部分确认、未接收 |
| missing / error | 端点缺失、读取或运输异常，含未知回执后的停止 |

详细原因是单项最近尝试的状态，整管摘要仍使用原状态集合；下次可用时重新判断。无需修改过滤语法、画布区域或槽位表示。