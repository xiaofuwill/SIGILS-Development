# SIGILS M8.3 · 第三轮接口契约（沿用第二轮 V2，补充网页行为）

2026-12-19 · [第三轮操作指南](../M8.3-第三轮操作指南.md) · [第三轮验收](../03-测试与验收/第三轮验收.md) · [第二轮验收](../03-测试与验收/第二轮验收.md) · [组回放与收发](../03-测试与验收/r2-group-samples.json) · [第一轮历史协议](contract-r1.md) · [交接](../M8.3-第二轮交接.md)

## 1. 会话及写入门禁

保持 V2 分帧。SessionCreate、SessionRejoin、SessionJoin、FactoryGet 请求和成功响应须携带四项顶层整数能力。第一轮只有前三项，不能与本轮混用。

~~~json
{"type":"FactoryGet","v":2,"reqId":"g4","stockPolicy":1,"distributionPolicy":1,"itemRules":1,"itemDistribution":1}
~~~

顶层 itemRules:1 与管道内规则表不同。缺能力、降级或错误类型不接受，中继关闭 4009。编辑席位和 CC 重连后重新核对匹配 reqId 的全量快照；没有证明时禁止写，包括普通删管、删机器及批次。能力不塞进管道、组或批次子项。失败不发布半成品；超时、回执不可信、断开时先同步核对，不能自动重投。以下只针对普通物品，不支持流体、打包机或任意脚本。

## 2. 单管字段（沿用）

以下是编辑已有管道的请求。独立单管的四轮账本见[首轮验收](../03-测试与验收/第一轮验收.md)。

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
- 只允许普通物品端点；多物品管只能加入有 itemOrder 的组。已保存单物品组的五种模式不受影响。多物品模板支持同会话内复制、单管草稿和批量粘贴。禁止用单物品模板直接覆盖多物品规则。
- 成功回执 ConfirmationResponse.diff 内沿用原有管道差分。对已有管道，规则字段新增、替换、移除分别为 [新表]、[旧表,新表]、[旧表,0,0]；新建或删除整管时随完整管道记录传递。全量及存档中无规则则省略，空条件为 []，不是 {}。前端以应用增量后的最终表比对写入期望。

## 3. 组配置、更新与存档

以下示例要求 a、b、c 均存在并已各自保存两种规则。可在同一 BatchRequest 中建管、改管、改组。建组默认采用首选管的已保存序列，用户确认后以组的 itemOrder 为准，之后移动成员或改变本地行序不自动改组序。

~~~json
{"v":2,"type":"DistributionAdd","reqId":"make-1","distributionId":"dist:metals","distribution":{"name":"铁煤","enabled":true,"mode":"weighted","limit":0,"intervalTicks":0,"itemOrder":["minecraft:iron_ingot","minecraft:coal"],"members":[{"pipeId":"a","weight":1},{"pipeId":"b","weight":2},{"pipeId":"c","weight":3}]}}
~~~

- 旧组省略 itemOrder，成员全为旧管。新组必须有 1–16 个合法、不重复 ID；所有成员都必须有 itemRules，逐 ID 集合与 reserve 一致，禁用项也算。成员可各自设启停、过滤、补货线、条件、行限额、整管额度和间隔。balance 对每个启用的规则行要求有效补货线，禁用行豁免。不同成员本地顺序不限。
- 2–64 条管，同源、同优先级、目标不重复且不是来源，每管至多一个组；成员权重 1–10000。组限额 0..2147483647，间隔 0..72000 刻。0 表示不设限，运行余额耗尽不是无限。成员列表、顺序、模式、权重跨物品共用。
- DistributionEdit 传完整组，DistributionDel 传组 ID。批次校验最终图，再存储、发布和回执。组增量是按 ID 整条新增、替换或删除，不能发局部数组补丁。CC 的替换可为 [0,新组]，删除为 [0,0,0]；首元素不可当作旧值还原。网页对比最终规则表和显式组写入。普通删管同步缩组，余一条时自动解散并回报 dissolvedDistributionIds，幸存管按原规则独立执行。
- V2 存档只保存配置。临时文件回读同时核验规则、组成员、权重和顺序，损坏不替换健康档。旧空组映射可省略。时钟、游标、舍入、锁存、窗口和累计均不入档。试用 Lab 是内存宿主；磁盘验收另用临时目录。

## 4. 单管调度（不入组时）

1. 沿用优先级、冲突分批与图失败时的串行回退。独立多物品管只走专用路径；失败也不进入旧单管或组循环。整管间隔以尝试起始时刻计，0 不限，不补跑。单管每轮最多 128 次物理推送，按管共享。
2. 在本轮准备阶段按物理设备去重读取。只计所属槽，按注册 ID 合计各种 NBT；实际选择按原过滤及变体执行。读取失败不视为空仓，端点缺失或不可读则本轮不发。已知列表内不存在的 ID 计 0。来源、目标判断使用本轮开始时的值，不因同轮送煤提前打开铁的条件。
3. 每行独立补货。低于启动值才开始，达到目标即结束（含本次实收补齐）；处在中间区间记住上次状态。条件关闭不会清掉已启动的补货。all 有假即假、全真才真；any 有真即真、全假才假；其余未知。只在真时发货，物理端点不可用优先于逻辑求值。
4. 可发量=min(过滤后该 ID 数量, max(0, 来源该 ID 总数−保留))；再取目标缺口、单项限额、管道剩额的小值。配置 0 表示不限制，运行余额 0 表示本轮用尽。只运启用且列出的 ID。保留不是跨控制器锁。
5. 每轮从游标环形遍历，单行至多进入一次发货。按实收扣管预算，正的部分回执不重投余量；零接收允许尝试下一种，不等于满箱。未知回执只认已确认前缀、停止整管本轮。下轮从第一个有正回执物品的下一行开始；无正回执时正常遍历结束后起点前移一行。公平单位为机会。
6. 配置持久化，时钟、游标、补货状态和计数不入档。移动、改名不重置。行按 itemId 关联，修改行启停、阈值、保留、组合方式或条件重建该行状态；只改单项限量不清累计。切换模式或改端点重建行状态。整管统计周期不一定与行一致，勿强行相加。

## 5. 逐物品组调度

1. 旧图调度器按优先级串行隔离组与相冲突的工作。暂停、禁用及图回退均不允许组员自行运行。先检查组间隔及各管时钟；全员冷却不推进物品起点。每次准备按物理设备去重，一份来源和各自目标快照，按 ID 汇总，过滤及物理分配保留 NBT 区分。目标不可读跳过该成员；来源读取失败整组不发。条件读准备值，不能借本轮到货解锁后续行。竞争组轮到时重新准备。
2. 从组游标环形走 itemOrder，每种至多一次。按 ID 匹配每管本地行及锁存。来源总量扣一次统一保留，再和合格成员匹配到的变体并集取小值。单次上限同时受目标缺口、行、管、组、物品库存和过滤约束。管余额跨物品，组余额跨管及物品。进入物理调用前预占，按实收结算；明确部分实收未收部分可给其他候选，不重投该成员该项。零实收不代表满仓。未知回执只记已确认前缀，本组本轮停止，下轮重新读；不猜测外设实际移动。整组最多 128 次 pushItems，零回执也占用。
3. 每种物品独立分配。roundRobin 首个正回执结束该项并推进成员游标；equal 按候选数向下整除，余数留来源，不够一份仍尝试后续物品；weighted 按权重分配，按候选组合修正整数舍入，拒收不累积追补债；balance 从同物品库存/补至最小者开始，同率按成员顺序；overflow 每种都从主目标开始。成功后下轮从首个正回执物品的下一项开始；正常尝试无实收前移一项。公平指机会而非件数相同。
4. 组模式、成员、成员顺序、权重、端点或组物品序列改变，重建组及各物品、成员的分配统计和游标。改名、纯移动、暂停不清累计。管道行计数与锁存仍按管和物品 ID 管理；只改组策略不清管道行计数。新旧周期可能不一致，不应相加。

## 6. 按需诊断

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
### 组内下钻

~~~json
{"v":2,"type":"MonitorGet","reqId":"read-2","groupIds":[],"manual":false,"itemDistributionId":"dist:metals"}
{"v":2,"type":"MonitorGet","reqId":"read-3","groupIds":[],"manual":false,"itemDistributionId":"dist:metals","distributionItemId":"minecraft:coal"}
~~~

两行是两个独立请求。itemPipeId 与组查询互斥，distributionItemId 必须指定组；管/组选择器为非空字符串，至多 512 个 UTF-8 字节。未指定组，不返回 distributionDetails。组或物品不存在、旧组无明细时省略该字段。合法组查询返回 distributionDetails = {distributionId, sampledAtMs, rows}：

- 仅组 ID：按 itemOrder 返回至多 16 行，每行 itemId、state、available（上轮候选成员数，不是库存）、total、recent5、recent60，不下发成员矩阵。指定一个 ID：仅一行加 members，按组顺序至多 64 项。每项含 pipeId 和第 6 节的单行字段，读数和原因来自管道行，件数采用该组的统计周期。成员 available 才是可发件数。
- 组内行另有 paused（组暂停）、groupLimit（组额度用尽）、remainder（平均不足）、waiting（综合等待）。interval 表示间隔，pushLimit 为整组物理保护；未知回执记 error。组摘要 available 为跨物品候选成员去重数；实收占比只比较同一物品与相同时间窗，分母为 0 即无样本。
- 不带库存 groupIds 时，明细查询不读外设、不推进时钟和游标。生产 CC 监听保留 500 ms 节流。Web 接口 queryMonitor(ids, manual, receive, itemPipeId?, itemDistributionId?, distributionItemId?)；网页只保留一个在途查询，摘要与当前下钻选择合并，不并发覆盖回调。

## 8. 第三轮网页与实验台边界

- 画布只显示规则数量和整管状态，不为标签逐管订阅。配置、隐藏检查器或打开全局列表时不再请求明细。运行监控仅按已保存配置选择一条管或一组；组内点击 ID 才带 distributionItemId。轮询间隔 1.1 秒，等待上限 8 秒，4.5 秒无新样本撤下读数。仅同一会话、工厂和焦点的短时快照可在断线时标旧显示。监控与写入分别关联请求，不因读取而推进模拟时间。
- 单管转换仅弹确认/取消，确认后改本地草稿，保存才写入。多转单清除规则和过滤并默认禁用；单转多或粘贴多物品模板清除旧过滤及单物品策略，界面无多物品过滤框或示例。旧存档的过滤仍由控制器执行，单管面板提示保存后清除。组矩阵仍先预览；确认整组时仅受影响的管道发整表 PipeEdit，最后为 DistributionAdd/Edit，合为一个 BatchRequest。与既有 V2 的单管单独保存、坐标快路和解散请求兼容。规则与条件仅录入英文注册 ID，不写入图标、译名或前端字段。
- 实验台独立于公开 WS 协议。私有 HTTP 操作与预设见[实验台接口](../02-源码/source/SIGILS-Web/lab/README.md)。虚拟库存、时钟、离线及回执故障可模拟，调度及实收仍以原 Lua 控制器为准。
