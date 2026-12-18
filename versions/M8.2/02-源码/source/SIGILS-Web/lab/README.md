# M8.2 · 本地分配实验台（LABX）

这是一次性的内存工厂。物品、设备和时钟由宿主模拟；运输、组策略、库存策略、配置变更和实收统计均由同一套 CC Lua 模块完成。浏览器不参与调度。关页后仍运行，停止服务后不保留编辑结果。不模拟配方、流体或包裹生产，不连接游戏、磁盘工厂或真机。

## 启动与隔离

在 Web 根目录使用已有 npm 依赖、Node 24 和安装有 lupa.lua54 的 Python。仅在已获授权并检查端口空闲后启动：

~~~sh
node --import tsx lab/server.ts
~~~

- 仅监听 127.0.0.1，代码 LABX。默认 3282，网页来源 8282；可用 SIGILS_DISTRIBUTION_DEMO=0 切回旧夹具。
- 需要保留原试用站时，可另用 8283 / 3283（独立内存工厂，同样是 LABX，单编辑器）。在 Web 根目录下分别运行以下命令（Bash，新站已运行时不要重复启动）。新站前端构建到独立目录，不修改默认中继地址。

~~~sh
VITE_SIGILS_WS_URL=ws://127.0.0.1:3283 npm exec --workspace @sigils/web -- vite build --outDir dist-extra
SIGILS_EXTRA_TRIAL=1 SIGILS_DISTRIBUTION_DEMO=1 node --import tsx lab/server.ts
# 另开终端
python -B -m http.server 8283 --bind 127.0.0.1 --directory apps/web/dist-extra
~~~

- 新站未被占用且仍是初始运行示例时，运行 `node --import tsx lab/trial-readonly.mjs --extra` 可验证资源、快照和两次实收。仅测 /healthz 不能证明控制器正在响应。私有时钟至多保留一轮未完成工作，不积压补跑。
- SIGILS_E2E=1 选 3382，旧 E2E 默认不变；**仅同时**设置 SIGILS_DISTRIBUTION_DEMO=1 才启用分配实验，网页来源 18280。
- SIGILS_SMOKE=1 选 3380；SIGILS_LARGE_TEST=1 选 3383。两者不启用实验命令。旧夹具仍支持 SIGILS_WORKSHOP_DEMO=1，额外提供备用管。SIGILS_NATIVE=1 使用原生区间槽位。
- 网页入口仅在本机指定地址且探测到分配实验能力时出现。选择「实验台」，可查看库存、单次补料（1–100000 件）、停止或设置自动供料、停止/恢复全局消耗、修改 A–H 单台速率（0–1024 件/秒）、填满、清空、离线、恢复。可清空原料仓。离线保留库存且停止消耗，恢复后不补扣；填满和清空直接改变模拟库存，不计为运输回执。要维持堵塞，先停止消耗。
- 预设选择只预览，**切换或重置需要确认**，成功后销毁旧场景状态、断开旧编辑器，网页刷新后读取新快照。原有本地画布偏好不是工厂存档。未确认或请求失败不自动重发。编辑器不可写时实验控件只读。

## 布局、参数和实收对照

中央 create:item_vault_82:g1，63,000 格 × 64 件铁锭。左列 A/C/E/G，右列 B/D/F/H。目标物理 ID 为 minecraft:barrel_1 至 _8，槽组后缀 :g1；管道 lab:A 至 lab:H，共用同一来源、优先级 0、保留 0、无过滤；示例组 ID dist:demo。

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

## 本地 HTTP 测试接口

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
python -B -X utf8 lab/scenarios-check.py
node lab/labApi-check.mjs
node node_modules/typescript/bin/tsc --noEmit --allowImportingTsExtensions --strict --skipLibCheck --module ESNext --target ES2022 --moduleResolution Bundler --jsx react-jsx lab/server.ts apps/web/src/LabPanel.tsx
~~~

Python 测试覆盖展开和原生区间两模式下的五种实收、设备模拟、监控增量、私有 JSON-lines、重建虚拟机和旧夹具初始化；Node 测试使用内存请求流核对来源、方法、令牌、确认、边界及限流，不启动端口。三条检查不等于整站浏览器、实际 WebSocket 或真机验收。原始 smoke、分配联测、Relay 与大场景脚本仍保留。
