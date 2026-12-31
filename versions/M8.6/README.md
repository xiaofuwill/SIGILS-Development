# M8.6 · 大图操作与 V2 本机联调

[项目首页](../../README.md) · [开发记录](../../docs/DEVELOPMENT.md) · [全部版本](../README.md)

2026-12-26。预览器与联调页面共用源码。改进了搜索分页、画布渲染和回执丢失后的重新同步。下一阶段使用 [M8.7 R2 主控](../M8.7-R2/README.md) 做运输试验。

当时通过 67 个文件的 693 项测试和 11 组浏览器回归。合成场景含 500 台机器、600 条管道和 12 个分配组。和 M8.5 相比，搜索展开的中位数从 162 毫秒降至 75 毫秒，拖动十步从 1,217 毫秒降至 861 毫秒。详见[性能对照](../../docs/DEVELOPMENT.md)。

## 源码与构建

在本目录执行，使用 Node.js 24 与 npm 11。保留整个工作区，[模拟器](apps/web/src/simulation.ts) 会引用 [测试替身](tests/support/fake-cc.ts) 和 [分帧实现](apps/server/src/frames.ts)。

```sh
npm ci
npm run typecheck
npm test
npm run build:web
```

[编辑器](apps/web/src/) · [中继](apps/server/src/) · [共享包](packages/) · [合成用例](tests/support/b7Synthetic.ts) · [字体许可](apps/web/public/licenses/)

## 本机试用

在 PowerShell 中可用内置小型样例。关闭该终端后预览变量随之失效。

```powershell
$env:VITE_SIGILS_PREVIEW = 'true'
npm run build:web
npm run preview --workspace @sigils/web -- --host 127.0.0.1
```

模拟修改刷新即重置。`?atlas` 和 `?stress` 分别需要站点根目录下的 `atlas.json` 和 `stress.json`。公开快照不带这些拓扑。

联调时另开终端，在未设置预览变量的环境构建网页。前端默认连接 `ws://127.0.0.1:3285`，中继默认监听 3080，启动前须统一端口。使用 `npm run typecheck` 构建中继后，可在 PowerShell 设置 `$env:PORT = 3285`，再运行 `npm start --workspace @sigils/server`。开发脚本 `dev:web` 默认对所有网卡监听，本机试用请使用上面指定回环地址的命令。

这里保留源文件、依赖锁、测试和字体许可，省去了安装依赖、构建产物、现场数据和旧版启动器。需要可运行的 Windows 包请看 [Local 1.2.1 R1](../Local-1.2.1/README.md)。
