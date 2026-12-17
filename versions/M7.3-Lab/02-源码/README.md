# SIGILS M7.3-Lab | 源码与复验 · 2026-12-16

当前阶段以本文件为准。历史 README、docs 和测试矩阵保留作追溯，不代表本阶段签核。基线 M7.2.1-candidate-20261214-r4，原始 ZIP SHA256 82b3a5b97b92130d2320bed999fe313a586da311b67800ba8bdd1ac8b46bdf79。

- source/SIGILS-Web/apps/web/src：React / React Flow 编辑器。包含终端风格、搜索检视、单次执行、整机拖动、分组拆分避重、上进下出、直连/回流避让、有限画板、小地图及超过 320 格整机折叠、精简备注。删除与合并不弹窗；异常及写入限制仍保留。
- source/SIGILS-Web/apps/server：独立中继；packages：协议与模型等；lab：虚拟控制器桥接；tests：自动化回归。保留完整工作区及 npm 锁文件，不含开发依赖目录。
- source/CC-v4.3/SIGILS-v4.3-source：游戏端 Lua 源码、测试及 Python 入口。其下 SIGILS-v4.3-source 中除 README-v4.3.txt 外的 33 项构成部署 pkg。
- browser-check：隔离浏览器检查脚本，独立 npm ci 后需要本机 Edge。脚本使用 8197 站点并改连 3198 的独立 Lab 控制器（SIGILS_E2E=1）。部分脚本改变测试夹具，不能用作生产监测。

## 重建

Node 24.16、npm 11、Python 3.13、lupa 2.8。在 source/SIGILS-Web 执行：

    npm ci
    npm run typecheck
    npm test
    npm run build:web

默认 apps/web/.env.local 是本地试用配置（只含两个公开 Vite 参数），输出 apps/web/dist。安装依赖后可回到本目录双击 Start-SIGILS.cmd，需 PATH 中 python 可导入 lupa.lua54。独立版重建：在副本中设置 VITE_SIGILS_LAB=false、VITE_SIGILS_WS_URL=ws://localhost:3000，将 apps/web/index.html 标题的“虚拟工厂”改为“独立编辑器”，再执行 npm run build:web。npm run build:server 生成 apps/server/dist。

在 source/CC-v4.3/SIGILS-v4.3-source 执行 python _run_lua_tests.py。大仓库折叠试用.json 是 320/321/1620 格测试夹具，不可从网页导入，不是用户布局。部署包另附无需重新编译的两个站点和中继。

## 2026-12-16 网页补充

只保留导出。独立版输入四位英文字母，可按 Enter 或点连接；Lab 版自动加入 LABX，断开后聚焦本地会话框按 Enter 可重连。检视面板只在选中机器、容器或管道时显示，点击空白隐藏，不影响拆分分组。

浏览器复验：在 browser-check 下运行 node editor-controls.mjs。需提前开启 3198 隔离控制器，SIGILS_CHECK_URL 与 SIGILS_EDITOR_URL 分别指定 Lab 和独立网页地址（默认 18216、18217 端口）。board.mjs 的大仓库场景通过测试快照注入，不依赖网页导入。

## 20261216-r3 · 管道过滤

选择管道后展开「过滤规则与示例」，默认显示「基础名单」。点示例替换本地输入，点击「保存管道设置」才会提交；留空表示全部放行。

- 基础名单：`&iron_ingot` 放行 ID 路径包含 iron_ingot 的物品，`!&iron_ingot` 排除这些物品。路径指冒号右边的部分，不含模组名。
- 并列白名单用竖线：`&iron_ingot|&gold_ingot`。并列黑名单用空格：`!&iron_ingot !&gold_ingot`。
- 组合过滤：空格表示「且」，竖线表示「或」。先判断同一组内的条件，再看是否有任一组成立。
- 特殊过滤：模组、标签、NBT 哈希、显示名与包裹地址。`!#warehouse` 也放行普通物品；只要其他地址的包裹可用 `#* !#warehouse`。
- 高级匹配：`&stone` 也会匹配 redstone 和 stone_bricks；若只想匹配路径 stone，用 `&^stone$`。^ 与结尾的 $ 均非必填。包裹地址使用独立的通配规则。

复验：在 browser-check 下运行 python -X utf8 filter-semantics.py；运行 node filter-guide.mjs 前按上文准备全新的 3198 隔离控制器及两版网页。后者会保存测试管道、添加外设，切勿接入正式数据。
