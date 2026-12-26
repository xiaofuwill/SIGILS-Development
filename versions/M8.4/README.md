# SIGILS M8.4 · 本地物流开发版

[项目首页](../../README.md) · [上一版 M8.3](../M8.3/README.md) · [验收记录](07-实机验收/README.md) · [v8.4 下载页](https://github.com/xiaofuwill/SIGILS-Development/releases/tag/v8.4)

**B17.13 于 2026-12-25 冻结，已通过离线复验，尚未部署到实机。** 这次修订修复了物品和流体过滤、连接出错时的目标显示、分组改名回执校验等问题。此前 ATLAS 工业园的一小时实机测试使用 B17.3 主控和 B17.1 网页，结果只适用于当时的配置。

## 选择文件

| 用途 | 入口 | 包含内容 |
|---|---|---|
| 阅读或修改程序 | [CC 主控](02-源码/CC/) · [Web 与中继](02-源码/SIGILS-Web/) | 157 个源码与模板文件，加 63 个测试、辅助文件和配置。可直接按下文构建。 |
| 复现冻结结果 | [下载完整冻结包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v8.4/SIGILS-M8.4-freeze.zip) · [复验说明](08-冻结交付/复验说明.md) | 原始 317 项，含源码、独立测试、运行文件、修订差异、离线证据及历史候选包。 |
| 检查运行文件 | [下载独立运行包](https://github.com/xiaofuwill/SIGILS-Development/releases/download/v8.4/SIGILS-M8.4-runtime.zip) · [运行说明](08-冻结交付/运行说明.md) | 原始 74 项。59 项 CC、12 项网页和中继，与完整包载荷相同。需自备 Node 和 ws。 |
| 查明测试范围 | [一小时实机记录](07-实机验收/B17.11-三开关一小时实机验收.md) · [修订复验](07-实机验收/B17.12-综合审查与离线修订.md) · [最终冻结](07-实机验收/B17.13-最终冻结与复验.md) | 按时间区分修前实测与修后离线验证。 |

原始文件也保存在 [08-冻结交付](08-冻结交付/)，可用 [SHA256SUMS](08-冻结交付/SHA256SUMS) 比对下载内容。GitHub 自动生成的 Source code 压缩包包含全仓历史。只需要 M8.4 时，选择上表的单独附件。

## 在源码目录开发

保留整个 `versions/M8.4/` 目录。归档已将冻结包中的 `source/` 与 `tests/SIGILS-Web/` 按原路径合并到 [02-源码](02-源码/)。三项 B7 测试还会读取同级的 [两份合成样例](07-实机验收/P2/README.md)。单独复制 Web 目录会丢失它们。

从仓库根目录执行以下命令。归档复验环境为 Windows、Node.js 24.16.0、npm 11.13.0。首次安装需要访问锁文件中的 npm 包来源或具备完整缓存。

```sh
cd versions/M8.4/02-源码/SIGILS-Web
npm ci
npm run typecheck
npm test
npm run build:web
```

中继输出在 `apps/server/dist/`，网页输出在 `apps/web/dist/`。本次干净构建通过 59 个测试文件中的 602 项测试。Vite 提示主脚本约 551 kB，gzip 后约 195 kB。以上命令不需要启动游戏或连接真实工厂。

| 想看哪一部分 | 从这里读 |
|---|---|
| CC 主控、运输和保护 | [sigils.lua](02-源码/CC/sigils.lua) · [调度](02-源码/CC/sigils/controller.lua) · [过滤](02-源码/CC/sigils/filter.lua) · [安全检查](02-源码/CC/sigils/safety.lua) |
| 编辑器与画布 | [App.tsx](02-源码/SIGILS-Web/apps/web/src/App.tsx) · [BoardView.tsx](02-源码/SIGILS-Web/apps/web/src/BoardView.tsx) · [安全中心](02-源码/SIGILS-Web/apps/web/src/SafetyCenter.tsx) |
| 中继、协议与数据模型 | [服务入口](02-源码/SIGILS-Web/apps/server/src/index.ts) · [能力检查](02-源码/SIGILS-Web/apps/server/src/capabilities.ts) · [共享包](02-源码/SIGILS-Web/packages/) |
| 回归用例和变更 | [Web 测试](02-源码/SIGILS-Web/tests/) · [中继测试](02-源码/SIGILS-Web/apps/server/test/) · [修订文件摘要](07-实机验收/changes/index.json) |

## 校验原始包

将选定的 ZIP 解到一个新的空目录，进入解压后的根目录运行以下命令。两个包都附带校验程序，使用 Python 3.13.15 验证。程序会检查文件集合和摘要，请保留原有目录结构。

```sh
python -B -X utf8 verify.py
```

仅完整包附带重建工具。安装含 `lupa.lua52` 的 Python 环境后，可在完整包根目录运行 `python -B -X utf8 tests/rebuild_cc.py`，复建 58 个 Lua 文件并核对 260 项过滤场景。严格重建 Web 还会核对冻结时的 Windows 依赖树，详见[复验说明](08-冻结交付/复验说明.md)。要校对 Git 中的 220 个源文件，可在 `02-源码/` 运行 `sha256sum -c ../M8.4-源码归档清单.sha256`（Git Bash）。

## 试验环境与使用边界

| ![ATLAS 10X 工业园鸟瞰示意图](04-十倍厂交付/01-ATLAS鸟瞰.png) | ![ATLAS 10X 直连试验区设备和供料导览](04-十倍厂交付/03-ATLAS直连导览.png) |
|---|---|
| [工业园布局](04-十倍厂交付/01-ATLAS鸟瞰.png) | [直连供料与设备分区](04-十倍厂交付/03-ATLAS直连导览.png) |

图示来自 ATLAS 10X 建厂阶段，供理解试验场布局。仓库未收录世界存档、实际工厂配置或现场控制脚本。

- CC、网页和中继需按同一版本配套使用。[新装模板](02-源码/CC/sigils/sigils-config.dist.json) 的 `starFair`、`depotPace`、`basinBatch` 默认为关。历史一小时试验三项均开，请保留既有配置并逐项核对。
- 本阶段只验证本地环境。变更前先停运、核账并备份。未知写入或回执丢失时先核对实物，避免重复执行。参见[回退手册](08-冻结交付/回退手册.md)和[已知限制](../../docs/LIMITATIONS.md)。
- [GPL-3.0](../../LICENSE) · [项目来源](../../NOTICE.md) · [第三方组件许可](THIRD-PARTY-NOTICES.txt) · [源码 SHA-256 清单](M8.4-源码归档清单.sha256)
