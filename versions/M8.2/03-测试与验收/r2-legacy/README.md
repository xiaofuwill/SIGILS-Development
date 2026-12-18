# M8.2 · 第二轮既有网页回归

## 首轮 dist 基线（2026-12-18，北京时间）

- 本地离线 npm ci 锁定 playwright-core 1.56.1；Node 24.16.0 下运行器、封装、10 个入口均通过 node --check。直接启动 monitor 及传入未知用例均在联网前拒绝（预期退出 1）。独立 filter-semantics.py：30 示例、102 个正反例及空过滤通过。
- [初次尝试](2026-12-17T21-09-33.410Z/results.json) 与 [单项尝试](2026-12-17T21-11-05.164Z/results.json) 受限于 spawn EPERM，尚未启动 Lab 或浏览器、未发生连接；三口复核空闲。初次记录包含首轮 dist 哈希（JS d6cb8d0d18dc706af0a88d4e3518729e6fa6edea0f2d2b9d47f1f2b26117bd0d）。这是执行环境阻塞，不能记为功能失败或通过。
- 集成环境首次运行已看到 [加入预览](2026-12-17T21-11-34.131Z/join-preview.png) 的「保留独立机器，不合并容器」、[落地两台](2026-12-17T21-11-34.131Z/join-saved.png) 和 [同区合并后六台左对齐](2026-12-17T21-11-34.131Z/aligned-column.png)，但未产生完整 JSON。集成方将 Windows IPC 断开后等待的事件由 close 改为 exit，保留独占重绑校验；[region-replay 复跑通过](2026-12-17T21-14-08.590Z/results.json)，包括合并及九项排版。两个连接均为 3382，Lab 正常退出，端口释放。

## 运行

在工作区根目录，已有 Web 依赖和 Lab 构建产物、Node 24、Python 3.13 + lupa.lua54、Edge 时：

~~~bash
(cd sigils-M8.2/02-源码/browser-check && npm ci --offline --ignore-scripts --no-audit --no-fund) # 仅缺测试依赖时
node sigils-M8.2/02-源码/browser-check/run-legacy.mjs
node sigils-M8.2/02-源码/browser-check/run-legacy.mjs region-replay multi50 # 选跑示例，不附加扩展名
python -B -X utf8 sigils-M8.2/02-源码/browser-check/filter-semantics.py # 独立离线检查
~~~

请串行执行，不要另开静态服务或 Lab。单独调用各 mjs 用例会在启动 Edge 前拒绝。运行器不会安装、构建或写入 Web 目录。每次运行生成 UTC 时间目录，覆盖风险由本次目录隔离：results.json 每例更新，记录 dist 各资源 SHA-256、用例、启动日志、子进程 PID、浏览器端点、策略拦截、断言、退出与端口释放；另存实际截屏和监控样本。**检查进程退出码及 results 长度、每项 pass/released**，中途停止时不能把 cases 清单当作完成项。

## 隔离约束

- 只在 127.0.0.1 上尝试独占绑定 3382、3383、18280；遇占用报错中止，不连接、不查杀已有服务。按批次只读加载当前 apps/web/dist 到内存，防止运行中途混用不同版本资源。
- 每项重启静态 18280、临时 Lab 子进程及无头 Edge。清空继承的 SIGILS_* 变量，固定 E2E=1；仅 multi50 启用 LARGE_TEST=1。常规夹具不启用备用管道。等待所属子进程发出对应端口的 LABX 就绪日志；结束用私有 IPC 断开触发其关闭逻辑、关闭静态监听并逐口复核。90 秒超时中止。无自启动、无持久化试用站。
- 仅允许 GET 本地静态资源，禁用 Service Worker；WebSocket 构造器在导航前改到 3382（multi50 为 3383），board 自带定向和快照包装。响应头 CSP connect-src 仅放行当例端点，并核对实际 socket。两个纯前端夹具用 EventTarget，CSP 禁止真实连接且断言 socket 数为零。已去掉 monitor 的外部会话入口、历史可变网址及越界截图路径。

## 回归映射

按现有测试复现录像中的操作路径，非重新读取或逐帧比对原录像。另有 distribution 用例启用八目标实验夹具，仅此用例额外放行本机 3382 的 /lab 确切路径（GET/POST/OPTIONS）。内存测试副本替换试用地址，页面 WebSocket 固定到当例端点，不修改已构建的资源。最终结果见[第二轮验收](../第二轮验收.md)。

| 用例 | 重点 |
|---|---|
| region-replay | 移出后拖入：仅加入预览、不合并，落地与刷新；同区再拖合并；网格、六对齐、两均布逐一检查不重叠且选区可见。 |
| workshops | Ctrl 追加/取消、建区命名、折叠内外连线、刷新、标题拖两台只发一批、搜索、解散保坐标、网格。 |
| clipboard | Ctrl+C/V 与输入框隔离、同类草稿、混合拒绝、批量两条 PipeEdit、不复制端点/名称/启停、刷新及单管保存。 |
| multi50 | Ctrl 框选 50 台、同偏移移动、单批 50 编辑、快捷键与空白、刷新坐标、63+1、窄屏计数居中。 |
| stock-policy | 阈值非法不下发、保存及重连、96 → 来源保留 32 + 目标 64、清空策略。 |
| monitor | 摘要铁锭 96、其他 2 种、统计折叠、切回槽位、仅只读请求。 |
| aggregate | 实际 Lab 添加 1620 格，63+1，拒绝伪造/自投，拆组、普通及非连续区间转移、重同步。 |
| board | 包装只读快照，模拟 320/321/1620 格，检查边界、地图、折叠、重连、零写入。两份替换快照补齐 distributions:{}。 |
| fold-pulse | 纯前端夹具：折叠再展开、三种路径脉冲和取消选择、零写入。 |
| stable-layout | 纯前端夹具：25 台中拖动三台，不带动其余机器；重同步、折叠和刷新。 |
