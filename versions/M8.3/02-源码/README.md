# SIGILS M8.3 · 第三轮（规则编辑、分配矩阵与运行监控）

这是 M8.2 拖动优化版的独立开发副本。没有游戏部署或常驻服务。见[操作指南](../M8.3-第三轮操作指南.md)、[第三轮交接](../M8.3-第三轮交接.md)、[接口契约](../01-设计与协议/contract.md)、[验收](../03-测试与验收/第三轮验收.md)。

- [Web / 中继](source/SIGILS-Web/) 使用锁定 npm 依赖；[CC](source/CC-v4.3/SIGILS-v4.3-source/) 使用内置 Lua 工程和 Python 3.13 + lupa.lua54 离线夹具。测试必须从副本运行。
- 从版本根目录执行 `python -B -X utf8 03-测试与验收/round3.py`，然后 `node 02-源码/browser-check/run-legacy.mjs`。缺依赖时分别在 Web 根和 browser-check 目录安装锁定依赖：`npm ci --offline --no-audit --no-fund`。
- 第三轮可编辑独立管道规则与成员矩阵，按已保存配置查询运行诊断。统一使用英文物品注册 ID；不内置物品图标和中文物品名。由 CC 执行，网页不承担调度。
- [实验台](source/SIGILS-Web/lab/README.md) 为内存工厂，手动启动另需授权。新候选端口 8284 / 3284。旧站 8283 / 3283 不动。新旧端不能混用；不要向游戏投放此开发副本。
