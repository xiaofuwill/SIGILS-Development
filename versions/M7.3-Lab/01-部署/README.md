# SIGILS M7.3-Lab | 运行与部署 · 2026-12-16

本包是阶段试用交付，不是生产发布。两种网页用途不同；不要把 Lab 的固定会话当成正式中继。解压后运行，不要直接在 ZIP 里双击。没有包含任何实际存档。

## A. 本机试用（推荐先用这个）

1. Windows，验证环境 Node.js 24.16、Python 3.13、lupa 2.8（含 lua54）。需要时用 python -m pip install lupa==2.8 安装。无需 npm install。确认 3197、8197 空闲。
2. 双击 Start-Lab.cmd，打开 http://127.0.0.1:8197/ 。启动的两个窗口分别为 Lab 中继和静态站点。手动启动也可分别在本目录运行以下命令：

    node runtime/lab/server.mjs
    python -m http.server 8197 --bind 127.0.0.1 --directory Lab-Web

只允许一个编辑器，自动加入 LABX。不要移动 CC-v4.3、runtime、Lab-Web 的相对位置。虚拟工厂使用真实 Lua 逻辑、模拟外设，默认 7 台机器 / 9 个容器 / 3 条管道。删除合并单次执行；数据在内存，关闭前可导出 JSON 留存；网页不提供导入或恢复功能。Ctrl+C 关闭两个窗口里的服务。

## B. 自建中继和独立编辑器（不使用 LABX）

- Web/ 是独立静态网页。须以此目录作为站点根路径，不能用 file://。本机预览：python -m http.server 8198 --bind 127.0.0.1 --directory Web 。
- Start-Relay.cmd 以 Node 运行 runtime/relay/index.js，默认监听 127.0.0.1:3000；健康检查 /healthz。也可手动设置 HOST、PORT、ALLOWED_ORIGINS 后运行。若另机接入，按实际网络配置可信中继、TLS 和访问限制，不要直接开放到公网。网页默认 ws://localhost:3000，可在面板改为同一个中继地址；HTTPS 网页使用 wss://。CC 所在主机的 localhost 不一定是网页主机。
- CC/ 包含 sigils-v4.3-utf8.pkg、sigils-v4.3-packager.lua、startup.lua。原生 SIGILS-V4.0-PACKAGE-2 格式，33 项；CC-v4.3/ 内是逐字节对应的运行源码。部署前备份原有程序、配置、存档与启动文件，在独立测试电脑根目录放入打包器和 pkg 后运行：

    sigils-v4.3-packager.lua unpack sigils-v4.3-utf8.pkg .sigils

**首次运行前**：发行源码保留上游默认服务器，并非自建中继。把 .sigils/sigils/sigils-config.dist.json 复制为根目录 sigils-config.json（已有则备份并就地编辑），将 server 改为受信任且 CC 可达的自建中继，再运行 .sigils/sigils.lua。startup.lua 仅为可选自启动示例，勿覆盖原有启动逻辑。使用游戏端生成的四位会话码加入，不使用 LABX。

未在本轮安装到游戏电脑，未做真实运输或公网部署验证。runtime/node_modules 仅放置中继运行所需 ws 库；许可证随附。

## 2026-12-16 网页补充

只保留导出。独立版输入四位英文字母，可按 Enter 或点连接；Lab 版自动加入 LABX，断开后聚焦本地会话框按 Enter 可重连。检视面板只在选中机器、容器或管道时显示，点击空白隐藏，不影响拆分分组。

## 20261216-r3 · 管道过滤

选择管道后展开「过滤规则与示例」，默认显示「基础名单」。点示例替换本地输入，点击「保存管道设置」才会提交；留空表示全部放行。

- 基础名单：`&iron_ingot` 放行 ID 路径包含 iron_ingot 的物品，`!&iron_ingot` 排除这些物品。路径指冒号右边的部分，不含模组名。
- 并列白名单用竖线：`&iron_ingot|&gold_ingot`。并列黑名单用空格：`!&iron_ingot !&gold_ingot`。
- 组合过滤：空格表示「且」，竖线表示「或」。先判断同一组内的条件，再看是否有任一组成立。
- 特殊过滤：模组、标签、NBT 哈希、显示名与包裹地址。`!#warehouse` 也放行普通物品；只要其他地址的包裹可用 `#* !#warehouse`。
- 高级匹配：`&stone` 也会匹配 redstone 和 stone_bricks；若只想匹配路径 stone，用 `&^stone$`。^ 与结尾的 $ 均非必填。包裹地址使用独立的通配规则。
