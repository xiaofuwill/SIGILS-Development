# SIGILS M8.0 R1 · 智能物流

在普通物品管道检查器展开「智能物流」。补货、来源保留、运输间隔独立开关，使用原保存按钮。补货与保留按单一小写注册 ID 合计（同 ID 的不同 NBT 一起计数），只发同时符合原过滤器的物品。单独设置间隔不限制物品种类。包裹、流体沿用原调度。

**试用**：点原料箱 → 熔炉，清空示例的旧过滤条件，填 minecraft:iron_ingot，低于 16 补至 64、保留 32、单次上限 32、间隔 20 刻。原料箱有 96 个铁锭，熔炉输入初始 0，预期两次各 32，最后 32 / 64。再将保留改为 0 请关闭该开关。Lab 使用内存外设和实际 Lua 调度器，约每 100ms 运行一轮，不模拟合成、流体或包裹物流；关闭网页后控制器仍运行，重启 Lab 重置库存。

只统计端点分组的物理槽位。严格低于启动值才开始，达到目标停止；目标在两个数之间时保持已有补货状态。目标未满足但来源受限时显示来源保留；间隔中显示等待。20 游戏刻在正常速度下约一秒，是尝试间隔下限，不保证吞吐。运行状态不写盘。无跨玩家或多控制器原子锁。未知回执不计量，本轮不重试。

中继、CC、网页应均为 M8.0，要求 stockPolicy=1；V2 表示分帧和数据编码，不能证明旧版支持库存约束。不要用旧程序打开 M8 存档。

## M8.0 只读物流监控

底栏“库存摘要”切换视野内未折叠物品容器。显示按注册 ID 合计的前三种物品和数量，同名不同 NBT 合计，其余仅显示种数；常用物品用中文，悬停看原始 ID，未收录的物品直接显示注册 ID。切回“编辑槽位”可操作原有 63+1。每 1.1 秒最多轮询 8 组，视野内分批轮转；未打开摘要不额外读取展示库存。合并组按涉及外设的实际物理容量求和，超过 4096 格只手动刷新，结果是快照。无数据、不可用、外设缺失不等于空仓。包裹虚拟槽不汇总物品。液体容器按外设汇总 mB，以绿色横条显示实际液量与总容量之比；斜纹条表示未提供完整容量，不猜测百分比。多种液体悬停查看前三种和其余种类数。

点击管道查看可折叠的“管道统计”。仅真实返回量计入：近 5 秒合计 ÷ 5、近 60 秒合计、本次运行累计、上次成功时间和单次数量，单位件/mB/包。首次样本没有流动光段；后续运输中且有增量才播放。禁用、缺失、源空、过滤、阻塞、异常来自配置或运行证据，空闲表示当前没有更明确的证据。计数不进存档。只读 MonitorGet / MonitorSample 不确认编辑，不续期中继空闲计时；掉线、后台、超时等可能短暂显示无数据。实验站按内存外设回执统计。

# SIGILS M8.0 R1 源码 · 2026-12-18

以 M7.6 R2 为基线独立派生，未附运行依赖和真实工厂。以本说明、M7.5-契约.md 和 V2 源码为准。子目录原文档与旧测试名称保留实现沿革，不代表跨版本兼容。

在 source/SIGILS-Web 执行（Node 24、npm 11、Python 3.13 + lupa.lua54）：

    npm ci
    npm run build:web
    npm run typecheck
    npm test
    node --import tsx lab/codec-check.mjs
    node --import tsx lab/smoke.mjs
    node --import tsx lab/relay-check.mjs

设置 SIGILS_NATIVE=1 后再次跑 smoke.mjs；使用 3380、3381，确保端口空闲。codec-check 可接一个本地历史快照路径，只用于离线编解码对照，不是产品导入。在 source/CC-v4.3/SIGILS-v4.3-source 运行 python -X utf8 _run_lua_tests.py。浏览器测试需 browser-check 下 npm ci 及本机 Edge；在 Web 源码根用 SIGILS_E2E=1 启动 node --import tsx lab/server.ts，另开 python -m http.server 18280 --bind 127.0.0.1 --directory apps/web/dist，然后在 browser-check 在全新实例上依次 node monitor.mjs、node stock-policy.mjs、node board.mjs、node fold-pulse.mjs、node stable-layout.mjs、node aggregate.mjs。策略和聚合测试会写入隔离内存，重试前重启隔离实例。网页默认配置为 Lab；独立版构建设置 VITE_SIGILS_LAB=false 和 VITE_SIGILS_WS_URL=ws://127.0.0.1:3080。


开发版试用：安装依赖后在源码根运行 Start-SIGILS.cmd，浏览 http://127.0.0.1:8280/ 。测试专用中继 3382 与 Lab 3280 分离。
