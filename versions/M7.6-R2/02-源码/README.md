## M7.6 只读物流监控

底栏“库存摘要”切换视野内未折叠物品容器。显示按注册 ID 合计的前三种物品和数量，同名不同 NBT 合计，其余仅显示种数；常用物品用中文，悬停看原始 ID，未收录的物品直接显示注册 ID。切回“编辑槽位”可操作原有 63+1。每 1.1 秒最多轮询 8 组，视野内分批轮转；未打开摘要不读库存。合并组按涉及外设的实际物理容量求和，超过 4096 格只手动刷新，结果是快照。无数据、不可用、外设缺失不等于空仓。包裹虚拟槽不汇总物品。液体容器按外设汇总 mB，以绿色横条显示实际液量与总容量之比；斜纹条表示未提供完整容量，不猜测百分比。多种液体悬停查看前三种和其余种类数。

点击管道查看可折叠的“管道统计”。仅真实返回量计入：近 5 秒合计 ÷ 5、近 60 秒合计、本次运行累计、上次成功时间和单次数量，单位件/mB/包。首次样本没有流动光段；后续运输中且有增量才播放。禁用、缺失、源空、过滤、阻塞、异常来自配置或运行证据，空闲表示当前没有更明确的证据。计数不进存档。只读 MonitorGet / MonitorSample 不确认编辑，不续期中继空闲计时；掉线、后台、超时等可能短暂显示无数据。实验站有示例库存，不模拟物流成功。

# SIGILS M7.6 R2 源码 · 2026-12-17

M7.5 R1 独立派生，未附运行依赖和真实工厂。以本说明、M7.5-契约.md 和 V2 源码为准。子目录原文档与旧测试名称保留实现沿革，不代表跨版本兼容。

在 source/SIGILS-Web 执行（Node 24、npm 11、Python 3.13 + lupa.lua54）：

    npm ci
    npm run build:web
    npm run typecheck
    npm test
    node --import tsx lab/codec-check.mjs
    node --import tsx lab/smoke.mjs
    node --import tsx lab/relay-check.mjs

设置 SIGILS_NATIVE=1 后再次跑 smoke.mjs；使用 3275、3375，确保端口空闲。codec-check 可接一个本地历史快照路径，只用于离线编解码对照，不是产品导入。在 source/CC-v4.3/SIGILS-v4.3-source 运行 python -X utf8 _run_lua_tests.py。浏览器测试需 browser-check 下 npm ci 及本机 Edge；在 Web 源码根用 SIGILS_E2E=1 启动 node --import tsx lab/server.ts，另开 python -m http.server 18276 --bind 127.0.0.1 --directory apps/web/dist，然后在 browser-check 依次 node board.mjs、node fold-pulse.mjs、node stable-layout.mjs、node aggregate.mjs。最后一项写入隔离内存，重试前重启隔离实例。网页默认配置为 Lab；独立版构建设置 VITE_SIGILS_LAB=false 和 VITE_SIGILS_WS_URL=ws://127.0.0.1:3076。

# SIGILS M7.6 R2 · V2 隔离试用版

这是大版本试用包，不与 R5 混用。没有导入旧工厂，也不包含真机存档。**不要解压到原电脑或原程序目录，不要在原网络上同时启动两套物流。**

## 先试虚拟工厂

在 Windows 解压整个包，保持目录关系。需 Node.js（验证用 24.16）、Python（验证用 3.13）和 lupa.lua54（验证用 lupa 2.8）。双击 Start-Lab.cmd，打开 http://127.0.0.1:8209/，使用独立 3209 端口和 LABX；也可分别执行：

    node runtime/lab/server.mjs
    python -m http.server 8209 --bind 127.0.0.1 --directory Lab-Web

从可用外设添加 create:item_vault_54（1620 格）或 _55（10000 格）。初始展开，手动收放。前 63 格独立；尾部为整行，可拖到本机空白拆出、拖到同机另一容器转移，也能作为普通槽的放置目标。跨外设/有洞时按真实序列列出段数；聚合区始终是当前分组第 64 项至末尾，不一定是物理第 64 号。没有伪造槽位。流体维持原交互。工厂在内存中，退出后清空。网页只能导出紧凑 V2，不提供导入。

## 独立站点与 CC（仅供后续经批准的空机测试）

Start-Relay.cmd 启动中继（127.0.0.1:3076），本地预览独立站点：

    python -m http.server 8276 --bind 127.0.0.1 --directory Web

打开 http://127.0.0.1:8276/ 。仅在新电脑根目录放置 CC 中的安装器与 pkg，确认没有旧 .sigils、startup.lua、配置或存档后才执行：

    sigils-v4.3-packager.lua unpack sigils-M7.6-utf8.pkg .sigils

先确认 .sigils/sigils/sigils-config.dist.json 的 server 是受信任且游戏端可达的 V2 中继。配置副本为根目录 sigils-config-v2.json。默认 ws://127.0.0.1:3076，回环地址指游戏服务端所在电脑，私网访问还取决于 CC 网络策略；不要直接对公网开放。手动运行 .sigils/sigils.lua，按 E 获取四字母会话。确认独立验证通过后才考虑启动文件。CC-v4.3 是沿用的目录名及安装器格式，不是旧协议。

## 安全和边界

- V2 网页、中继、CC 必须同版。主档 factory-v2.json、临时 .tmp、上一版 .prev 和 .bak 独立。没有自动升级或降级。首次无 V2 存档时自动发现外设；原版回退须停掉 V2 后回到原电脑和原档。不要重命名旧档冒充 V2。操作结果未知，先重新同步，禁止反复拖动。
- 整仓按外设跟随扩缩。连接/启动时更新，在线约每 10 秒探测，受 30 秒容量缓存及游戏负载影响。只改完整且连续、唯一归属的已标记物品仓；手动拆分后固定，不因外设恰好同大小而恢复自动。异常、缺失、零容量、越界时保留原数据。对已手工分配的仓缩容前请先停管并核对槽号。
- 单组 65,536、整厂 131,072 个槽是解码保护，不代表真机承载量。单帧至多 48 KiB，逻辑消息 2 MiB，一条连接同时只重组一条，10 秒超时。分片检查序号、总长度、请求号和 Adler-32；不是安全签名。极端碎片化可能先达到磁盘或通信上限。请预留主档、备份和临时文件空间。
- nativeSlotRanges 默认 false。单独启用需关机备份并改 V2 配置后重启；原生模式运输时按区间遍历，编辑和初始化仍会临时展开。先验证默认模式，再独立对照。真机覆盖范围请见独立验收记录。