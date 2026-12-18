# M8.3 · 隔离测试（LABX）

[现行契约](../../../../01-设计与协议/contract.md) · [验收](../../../../03-测试与验收/第三轮验收.md) · [操作指南](../../../../M8.3-第三轮操作指南.md)

单管旧回放：用 `node --import tsx lab/item-check.mjs` 回放两种物品的条件变化与真实回执，单独占用 3380，测试结束自动关闭。不要在旧站或用户工厂上执行。第三轮试用的默认场景为暂停的多物品单管；原单物品分配示例和旧实验台入口保留。

这是一次性的内存工厂。物品、设备和时钟由宿主模拟；运输、组策略、库存策略、配置变更和实收统计均由同一套 CC Lua 模块完成。浏览器不参与调度。关页后仍运行，停止服务后不保留编辑结果。不模拟配方、流体或包裹生产，不连接游戏、磁盘工厂或真机。

## 第三轮多物品实验台

仅试用端口 3284 的分配实验默认 r3line，初始第 0 轮、暂停。隔离 E2E 的 3382 仍需显式启用分配实验且初始为旧 default。两个入口共用同一个内存工厂。点底部「多物品实验台」展开，选择预设只预览，点「切换实验」或「重置实验」并确认才销毁旧工厂。要回旧预设，点原「实验台」切换。

沿用来源 create:item_vault_82、目标 minecraft:barrel_1 至 _8 和管道 lab:A 至 lab:H；A–D 主目标，E–H 备用。组 ID 为 dist:demo，非成员管初始禁用。下表数值顺序为 minecraft:iron_ingot / minecraft:coal，均关闭自动供料、消耗。

| 预设 | 核对方式 |
|---|---|
| r3line | 来源 200 / 80，A 初始 12 / 4。逐次单步 A 为 12 / 20、36 / 28、60 / 32、64 / 32。累计确认 52 / 28。 |
| r3equal | 100 / 5 平分至 A–C，各收 33 / 1，余 1 / 2。再投 2 / 1 可各收 1 / 1。 |
| r3weighted | 600 / 60 按 A–C 权重 1:2:3 分配，分别 100 / 10、200 / 20、300 / 30；C 容量 512。 |
| r3roundRobin | A 首行禁用，各项限 4。首轮 A 收 0 / 4，B 收 4 / 0。次轮 C 收 4 / 0，B 收 0 / 4。 |
| r3balance | 各补至 64，A 原有 8 / 48，B 原有 48 / 8。分别收 16 / 0 和 0 / 16。 |
| r3overflow | 仅首轮 A 拒收 minecraft:iron_ingot，A 收 0 / 11，B 收 20 / 0。再次投料优先给 A。 |
| r3limit | 组限 30，管限 12，A–C 首轮分别收 12 / 0、3 / 9、0 / 6。 |
| r3fault | 组限 10，管限 6；首轮 A 确认 6，B 实物增加 4 但丢失回执，组只计 6，停止本轮。次轮正常，累计确认 16。 |

单步和连续运行均由 Lua 控制器执行，每轮推进模拟时间 100 ms，暂停不推进。不追补墙钟时间，连续运行时不能单步。收起面板、关闭网页均不改变运行状态。面板展示实物库存，实收请查监控，不得用库存变化推算。点库存数可选择位置及 ID，亦可输入其他小写注册 ID。增减 1–100000 件，校验实际槽与堆叠空间，不足时整次拒绝。每个容器手动投料最多 64 种。清空只清所选 ID，手动操作不计运输。离线和恢复保留库存。

GET /lab 增加 running、round 和 source.items、targets.A.items 等注册 ID → 件数映射，原有字段、来源与令牌限制不变。新预设 POST /lab 示例：

~~~json
{"action":"reset","preset":"r3line","confirm":true}
{"action":"step"}
{"action":"run"}
{"action":"pause"}
{"action":"add","target":"source","itemId":"minecraft:iron_ingot","amount":16}
{"action":"consume","target":"A","itemId":"minecraft:coal","amount":4}
{"action":"clear","target":"A","itemId":"minecraft:coal"}
{"action":"online","target":"B","enabled":false}
~~~

增减和清空的位置限 source 或 A–H，设备在线状态限 A–H。两个故障仅在固定预设首轮触发，不接受故障注入命令。不匹配当前预设的操作返回 409。

## 第二轮逐物品分配联调

在 SIGILS-Web 根目录运行，依赖 Node、tsx、ws 和安装了 lupa.lua54 的 Python。下列两次串行执行，使用自启的源码中继 **127.0.0.1:3381**，不要同时运行 relay-check。脚本只在自己的子进程绑定成功后连接，退出会关闭套接字、中继和私有 Python/Lua 宿主。

~~~sh
SIGILS_NATIVE=0 node --import tsx lab/group-check.mjs
SIGILS_NATIVE=1 node --import tsx lab/group-check.mjs
~~~

- 通过生产中继转交编辑与监控请求，用 Web 的压缩、增量、快照、摘要和组详情校验逻辑核对 CC 响应。默认逐场景输出 JSONL；加环境变量 SIGILS_TRACE=1 可输出请求、回复和物理调用，脚本不写证据文件。
- 虚拟外设仅记录库存与物理调用，使用独立 stdin 单步驱动；不扩展公共协议，不连接游戏、不读写实际工厂。控制器分配、校验、监控、批次提交均运行真实 Lua 模块。故障场景有意模拟保存失败，stderr 的 save / restart 日志是预期行为，以退出码和末行 PASS 为准。
- 覆盖 A05–A07、暂停与脱机恢复、改变成员及拆组、原子修改和回滚、16 行与 64 成员下钻、旧能力拒绝。此回放不是浏览器实操、CC 真机或真实磁盘验收。旧单管回放使用独立的 3380。

## 启动与隔离

在 Web 根目录使用已有 npm 依赖、Node 24 和安装有 lupa.lua54 的 Python。仅在已获授权并检查端口空闲后启动：

~~~sh
node --import tsx lab/server.ts
~~~

- 仅监听 127.0.0.1，代码 LABX。默认 3284，网页来源 8284；可用 SIGILS_DISTRIBUTION_DEMO=0 切回旧夹具。先确认两个端口均空闲。不要复用 M8.2 实例。
- 旧单物品 default 场景下才可用 `node --import tsx lab/trial-readonly.mjs` 验证资源与两次实收。时钟至多一轮在途，/healthz 不证明控制器可用。
- SIGILS_E2E=1 选 3382，旧 E2E 默认不变；**仅同时**设置 SIGILS_DISTRIBUTION_DEMO=1 才启用分配实验，网页来源 18280。
- SIGILS_SMOKE=1 选 3380；SIGILS_LARGE_TEST=1 选 3383。两者不启用实验命令。旧夹具仍支持 SIGILS_WORKSHOP_DEMO=1，额外提供备用管。SIGILS_NATIVE=1 使用原生区间槽位。
- 网页入口仅在本机指定地址且探测到分配实验能力时出现。选择「实验台」，可查看库存、单次补料（1–100000 件）、停止或设置自动供料、停止/恢复全局消耗、修改 A–H 单台速率（0–1024 件/秒）、填满、清空、离线、恢复。可清空原料仓。离线保留库存且停止消耗，恢复后不补扣；填满和清空直接改变模拟库存，不计为运输回执。要维持堵塞，先停止消耗。
- 预设选择只预览，**切换或重置需要确认**，成功后销毁旧场景状态、断开旧编辑器，网页刷新后读取新快照。原有本地画布偏好不是工厂存档。未确认或请求失败不自动重发。编辑器不可写时实验控件只读。

## 旧单物品布局、参数和实收对照

中央 create:item_vault_82:g1，63,000 格 × 64 件 minecraft:iron_ingot。左列 A/C/E/G，右列 B/D/F/H。目标物理 ID 为 minecraft:barrel_1 至 _8，槽组后缀 :g1；管道 lab:A 至 lab:H，共用同一来源、优先级 0、保留 0、无过滤；示例组 ID dist:demo。

| 目标 | 默认容量（件） | 默认消耗（件/秒） |
|---|---:|---:|
| A/B 高速（各） | 512 | 32 |
| C/D 中速（各） | 256 | 16 |
| E | 128 | 8 |
| F | 64 | 4 |
| G 主仓 | 4096 | 0 |
| H 备仓 | 8192 | 0 |

运行示例以 1024 件启动，自动供料 96 件/秒；A–D 按 2:2:1:1，每轮最多 24 件，间隔 4 刻。E–H 不属于任何组，初始停用，可 Ctrl 多选建组再启用单管。测试其它分配时可先暂停示例组，避免竞争原料。每 100 ms 请求一次独立 Lua 循环，速率按照单调时钟累计，单次最多计 1 秒；宿主负载影响实际周期，不保证固定吞吐。面板约每秒读取一次。

五个精确预设关闭自动供料、全局消耗及无关管道。切换到新预设后立即开始运输，结果应查看累计实收，不能把库存变化当作累计实收。

| preset | 工况 | 预期 |
|---|---|---|
| roundRobin | A–D，256 件，组限 16 | 16 轮后各收 64 |
| equal | A–C，100 件 | 各 33，余 1；点 +2 后各累计 34 |
| weighted | A–C，600 件，1:2:3，组限 60；仅此场景 C 扩容到 512 | 10 轮累计 100/200/300 |
| balance | A–C 初始/目标 64/128、128/512、32/64；触发线为目标减 1，供 16 | 三者均有资格，B 满足率最低，实收 0/16/0 |
| overflow | G 预填 4083，H 空，供 64 | G 收 13，H 收 51；清空 G 后再供，重新优先 G |

## 本地 HTTP 测试接口（旧单物品）

GET /lab 返回 ok、service=sigils-distribution-lab、token、preset、consuming、source（count、rate、capacity）与 targets.A 至 targets.H（另有 id、name、online）。POST /lab 传 application/json 和 X-Sigils-Lab 请求头（GET 的 token，重置成功会轮换）。两者均需精确 Origin（http://127.0.0.1 或 http://localhost 加对应网页端口）和本地 Host。仅接受以下形状，无多余字段：

~~~json
{"action":"reset","preset":"equal","confirm":true}
{"action":"add","amount":2}
{"action":"supply","rate":96}
{"action":"consume","enabled":false}
{"action":"rate","target":"B","rate":16}
{"action":"fill","target":"A"}
{"action":"clear","target":"source"}
{"action":"online","target":"A","enabled":false}
~~~

reset 也接受 default 和上表其余 key。target 限 A–H，clear 额外允许 source。enabled 为布尔量，数量和速率为整数。仅接收定长、最多 512 字节的请求体；每秒 20 次有效读写，重置至少间隔 500 ms，共用至多 32 个待处理请求。实验命令使用私有前缀和单独的白名单，不扩展公共 WS 协议。离线与恢复由真实控制器生成 CcUpdatedFactory 并交给在线编辑器。上述限制防浏览器跨站及误用，不是针对同机恶意程序的身份认证；不要对外代理或共享端口。

## 仅离线复测（从 Web 根执行）

~~~sh
python -B -X utf8 lab/r3-check.py
node lab/r3-api-check.mjs
python -B -X utf8 lab/scenarios-check.py
node lab/labApi-check.mjs
node node_modules/typescript/bin/tsc --noEmit --allowImportingTsExtensions --strict --skipLibCheck --module ESNext --target ES2022 --moduleResolution Bundler --jsx react-jsx lab/server.ts apps/web/src/LabPanel.tsx
~~~

Python 测试覆盖展开和原生区间两模式下的五种实收、设备模拟、监控增量、私有 JSON-lines、重建虚拟机和旧夹具初始化；Node 测试使用内存请求流核对来源、方法、令牌、确认、边界及限流，不启动端口。三条检查不等于整站浏览器、实际 WebSocket 或真机验收。原始 smoke、分配联测、Relay 与大场景脚本仍保留。
