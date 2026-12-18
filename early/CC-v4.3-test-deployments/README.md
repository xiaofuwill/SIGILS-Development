# CC-v4.3-test-deployments

CC v4.3 的两个测试部署包（0.1 与 0.2），来自桌面 `sigils独立编辑器开发系列`。用于配合独立 Web 编辑器/本地 relay 进行部署测试；原始资料明确记载**未在真实 Minecraft 联机验证**。

## 包含内容

- `0.1/`：`sigils-v4.3.pkg`、`sigils-v4.3-packager.lua`、`startup.lua`，以及 `sigils-v4.3-测试版0.1部署包.zip`。
- `0.2/`：`sigils-v4.3.pkg`、`sigils-v4.3-packager.lua`、`startup.lua`、`sigils-config.json`、`部署说明-测试版0.2.txt`，以及 `sigils-v4.3-测试版0.2部署包.zip`。

## 0.2 相对 0.1 的变化

根据 [部署说明-测试版0.2.txt](0.2/部署说明-测试版0.2.txt)，0.2 与 0.1 的**唯一区别**是默认服务端地址改为本机独立 relay：

```text
ws://10.41.125.187:3000
```

改动位于包内的 `sigils/sigils-config.dist.json` 与 `sigils.lua` 的 `DEFAULT_SERVER_URL`，并新增根目录 `sigils-config.json`（优先于包内默认值）。使用前需：

- 先启动本地 relay（`SIGILS-Web` 的 `npm run dev:server` 或构建后的 `node apps/server/dist/index.js`）；
- 保证本机可访问 `10.41.125.187:3000`（同一台机器存档本机可用，跨机需可达）；
- 在 Windows 防火墙放行 3000 端口；
- 地址为局域网 IP，DHCP 变更后可能变化，必要时修改 `sigils-config.json` 的 `server` 字段并重启。

其他说明（安装命令、解包与启动、恢复 0.1）见原始说明文件。

## 使用边界

- **未在真实 Minecraft 中验证**；本目录只保留原始测试包与部署说明，不构成可部署真机版本的证明。
- `sigils-config.json` 中的 `10.41.125.187` 是作者当时局域网的地址，不是通用默认值；复用前请替换为本机地址。
- 与当前 M6/M7.x 包不要混用。来源与许可见仓库根 [NOTICE.md](../../NOTICE.md)、[LICENSE](../../LICENSE)；早期版本关系见 [early/README.md](../README.md)。
