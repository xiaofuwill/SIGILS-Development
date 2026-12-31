# NOTICE — 来源、修改与许可说明

## 1. 上游项目

- 项目：**SIGILS — Shack Industries Graphical Item Logistics Software**
- 仓库：<https://github.com/fechan/SIGILS>
- 作者/版权：fechan 及 SIGILS 贡献者
- 许可证：GNU General Public License v3.0（GPL-3.0）；上游仓库根目录的 LICENSE 为 GPLv3 全文。

本仓库是上述项目的衍生开发工作区，**不是上游官方仓库，未获上游作者认可或背书**。上游名称仅用于说明来源与兼容性。

## 2. 本项目的来源与修改

- **SIGILS v4.3 的 ComputerCraft Lua 控制器（目录名 `CC-v4.3`，源码目录 `SIGILS-v4.3-source`）是本项目作者（GitHub: xiaofuwill）在 [fechan/SIGILS](https://github.com/fechan/SIGILS) 源码的基础上逐代迭代修改与优化而成，并非从其他第三方获得。** 各版本 `02-源码/source/CC-v4.3` 的 Lua 代码、安装与打包脚本均属这一持续迭代的成果；`early/` 中保存的 CC v3、v3.1、v4.3 Unicode 源码及测试部署包同样是这一迭代过程中的历史快照。相对于上游源码的修改与新增见 [CHANGELOG.md](CHANGELOG.md)、各版本交付/验收文档及源码中的说明。SIGILS v4.3 是上游源码的修改版本，继续按 GPL-3.0 授权。
- Web 编辑器（TypeScript/Vite，`SIGILS-Web`）、WebSocket 中继、Lab 虚拟工厂、测试与本项目文档为本项目自行开发；未复制上游 Web 客户端实现。协议与兼容性契约参考了 fechan/SIGILS 公开的服务端接口及上游服务端实现（见源码中的 `docs/PROTOCOL-BASELINE.md`）。
- 开发方式：本项目的开发、迭代与文档整理基本借助 AI 辅助完成。
- 修改自 2026 年 8 月起（`early/CC-v3` 的 ZIP 条目时间为 2026-08-03 起），覆盖 2026-11 的早期开发快照（`early/`：CC v3–v4.3、Web 编辑器 M0–M7-UTF8、Baseline-B0、Handoff）与 2026-12 的 M7.3-Lab 至 M8.4 九个版本（M8.1、M8.2、M8.3 为仅源码快照），详见 [CHANGELOG.md](CHANGELOG.md)、[early/README.md](early/README.md) 与各版本目录。
- M7.x 与 M8.0 的部署包与源码包一同归档；M8.1、M8.2 与 M8.3 仅归档源码快照，没有部署包，其 source ZIP 为归档时生成。对应的完整源码随本仓库提供（`02-源码/` 与 source ZIP）。`early/` 保留作者当时交付的原始源码、构建产物、部署包、交付文档与 ZIP；`early/originals/` 是桌面原件的逐字节副本。早期目录中的 `README.md`、归档清单与校验文件为本次归档新增，不是原始交付。
- [M8.4](versions/M8.4/README.md) 保留 B17.13 原始完整冻结包和独立运行包。对应的 Lua、网页、中继、构建配置与测试见 [02-源码](versions/M8.4/02-源码/)。归档副本按原相对路径合并源码和 Web 测试，未改动输入文件内容。两份 B7 测试样例由包内脚本离线生成。
- 2026-12-31 追加 M8.5、M8.6、M8.7 R2、M10.2 和 [Local 1.2.1 R1](versions/Local-1.2.1/README.md)。本地版沿用上述 Lua 控制器并修改了设备发现、连接、运输恢复与容量检查。网页基于 M8.6，见[可编辑差异](versions/Local-1.2.1/web-delta.mjs)和[开发记录](docs/DEVELOPMENT.md)。
- 本项目新增与修改部分的版权归本仓库维护者（GitHub: xiaofuwill）及贡献者所有；上游部分版权归其原作者所有。两部分均按 GPL-3.0 授权。

## 3. 许可证与再分发

- 本仓库统一按 **GPL-3.0** 分发，许可证全文见 [LICENSE](LICENSE)。你可以按 GPL-3.0 使用、修改和再分发，但须保留许可证与来源声明、标明修改，并按 GPL-3.0 提供对应源码。
- 上游仓库当前的许可证标识为 GPL-3.0，根目录 LICENSE 为 GPLv3 全文。上游仓库内的 `SIGILS-Web/README.md` 有一则历史说明：上游仓库根目录标识为 GPL-3.0-or-later，而其 client 包声明 MIT；该说明同时指出项目的兼容性契约是独立定义的，未复制上游 UI 实现。**本仓库的 SIGILS v4.3 Lua 控制器是作者对上游源码的逐代修改与优化版本，并非上游的原始版本，仍沿用 GPL-3.0；** 本仓库的 Web 编辑器与中继为自行开发，未复制上游客户端文件，整体仍按 GPL-3.0 分发。若未来引入上游客户端文件或其他文件，请先核对该具体文件的许可。
- 本仓库按“现状”提供，不提供任何明示或暗示的担保，详见 LICENSE。

## 4. 第三方组件

- 各 `02-源码` 的开发依赖列在 `package-lock.json` 中，未随仓库复制 `node_modules`。M7.x 与 M8.0 的 `01-部署` 中包含必要的第三方运行时文件（例如 `runtime/node_modules/ws`，MIT 许可，其 LICENSE 文件随包保留），并在 `01-部署/licenses/` 下保留了对应的第三方许可文本；M8.1、M8.2 与 M8.3 没有 `01-部署`。`early/` 中的早期快照按其原始交付内容保存，不含开发依赖目录（`node_modules` 等），其中可能包含作者当时的构建产物、CC 部署包与第三方许可文件；早期资料不构成当前部署包。
- M8.4 网页包含 React、React Flow 等组件，运行中继需另备 ws。依赖版本见 [package-lock.json](versions/M8.4/02-源码/SIGILS-Web/package-lock.json)，相应许可与署名见 [THIRD-PARTY-NOTICES.txt](versions/M8.4/THIRD-PARTY-NOTICES.txt)。
- M8.5 和 M8.6 随附字体及各自的许可文件。Local 的中继和网页内嵌 ws、React 等组件，许可与署名见 [Web/NOTICE.txt](versions/Local-1.2.1/Web/NOTICE.txt)、[字体声明](versions/Local-1.2.1/Web/FONT-LICENSES.txt)及 [CC 署名](versions/Local-1.2.1/.sigils/CREDITS.txt)。M10.2 的依赖见[锁文件](versions/M10.2/package-lock.json)。
- 部署包中依赖的 Minecraft、CC:Tweaked 及相关模组属于第三方项目，未包含在本仓库中。

## 5. 无关联声明

本仓库及其维护者与 fechan、Shack Industries 或上游 SIGILS 项目不存在隶属、合作、赞助或背书关系。任何对上游名称的使用仅为说明来源。
