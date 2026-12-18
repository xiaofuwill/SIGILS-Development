# M7-UTF8.0 基线记录更正：加载器为 Forge 47.x（非 NeoForge）

**性质**：文档更正说明。**不修改** 冻结基线包内任何文件（基线仍为 167 文件 / 2,688,947 B，SHA-256 清单 166/166 未变）。
**触发**：M7-UTF8.0 审计在为 `unicode_strings` 取证时逐项核对加载器链，发现 M6.2.2.4.4 实机报告与交付说明中的「NeoForge」表述与实机环境不符。

---

## 1. 结论

目标实机（PCL2 实例 `HBF`，MC 1.20.1）的模组加载器是 **Minecraft Forge 47.x**，不是 NeoForge。
`03-CC源码-v4.3` 的 CC:T 依赖声明只与 **Forge 47** 一致。

---

## 2. 证据（均为磁盘实测，可复现）

### 2.1 CC:Tweaked 的 mod 元数据

`D:\PCL2\Snapshot 2.10.2\.minecraft\versions\HBF\mods\cc-tweaked-1.20.1-forge-1.120.2.jar`
（3,094,970 B，SHA-256 `3eff8465261958c834b386152b6a76f4910be6bfa9e7dee9a7adc42120127a56`）

jar 内 `META-INF/mods.toml`：

```toml
modId="computercraft"
version="1.120.2"
loaderVersion="[47,48)"
[[dependencies.computercraft]]
    modId="forge"
    versionRange="[47.1.0,48)"
    mandatory=true
[[dependencies.computercraft]]
    modId="minecraft"
    versionRange="[1.20.1,1.21)"
```

- `modId="forge"` + `[47.1.0,48)`：这是 **Forge** 的依赖坐标。NeoForge 的模组元数据在 1.20.1 时代同样写 `forge`，因此单看 toml 不足以下结论 —— 必须看第 2.2、2.3 条。
- 文件名 `-forge-`：CC:Tweaked 官方发布的 Forge 构建；NeoForge 构建是 `-neoforge-`。

### 2.2 加载器库目录

| 路径 | 是否存在 | 说明 |
|---|---|---|
| `.minecraft\libraries\net\neoforged\forge` | **不存在** | NeoForge 的加载器制品目录（`net/neoforged/forge/<ver>/forge-<ver>-universal.jar`） |
| `.minecraft\libraries\net\minecraftforge\forge` | 存在 | 含 `1.20.1-47.3.32`、`1.20.1-47.4.0`、`1.20.1-47.4.10`、`1.20.1-47.4.13`、`1.20.1-47.4.20`、`1.20.1-47.4.23`、**`1.20.1-47.4.29`**、`1.20.1-47.4.4`、`1.20.1-47.4.8`、`1.12.2-*`、`1.21.8-58.1.20`、`1.7.10-*` |

`net\neoforged` 目录**确实存在**，但只有它被 Forge 与 NeoForge 共用的公共库（`accesstransformers`、`AutoRenamingTool`、`bus`、`coremods`、`fancymodloader` 等），**没有** `forge` 加载器本身。这正是 Forge 47 的库布局（Forge 47 借用了 NeoForged 的若干公共组件），不能作为 NeoForge 的证据。

### 2.3 实例启动描述

`D:\PCL2\Snapshot 2.10.2\.minecraft\versions\HBF\HBF.json`：

- 字符串 `neoforge`（忽略大小写）出现次数：**0**
- `"mainClass": "cpw.mods.bootstraplauncher.BootstrapLauncher"`（modlauncher 引导，Forge/NeoForge 共用，不能单独定性）
- 类路径条目指向 `net/minecraftforge/...`（如 `net/minecraftforge/JarJarFileSystems/0.3.19/JarJarFileSystems-0.3.19.jar`）
- 无 `inheritsFrom` 字段（该实例是独立版本 JSON，不是继承式）

### 2.4 模组集合

`versions\HBF\mods\` 下约 110 个 jar 的文件名几乎全部含 `-forge-`/`Forge`/`FORGE`（`appleskin-forge-mc1.20.1-2.5.1.jar`、`jei-1.20.1-forge-15.20.0.132.jar`、`kubejs-forge-2001.6.5-build.26.jar`、`cc-tweaked-1.20.1-forge-1.120.2.jar` …），**没有任何 `-neoforge-` 命名的包**。

---

## 3. 受影响的文档（仅表述，不含数据）

| 位置 | 原文表述 | 更正为 |
|---|---|---|
| M6.2.2.4.4 实机验证报告 | 环境：MC 1.20.1 **NeoForge** | MC 1.20.1 **Forge 47.x**（实测 `1.20.1-47.4.29` 在库） |
| `04-CC部署包\部署说明.md` | 同上 | 同上 |
| M7.0 审计报告 §1 基线标识表 | 按实机报告转述 | 以本文件为准 |

---

## 4. 不修改冻结基线的原因

- `SIGILS-M6.2.2.4.4-源码候选\SHA256-MANIFEST.txt` 的 166 条哈希是本轮所有审计的定位基准；改动任何文件都会让「基线一致性」失去参照。
- 更正属于**元数据/文档**层面，不影响代码、协议、Schema、`.pkg` 内容。
- 因此更正记录写在本目录，等下一次基线发布（M7.1 或 M7-UTF8.4 交付包）时同步进 `05-文档`。

## 5. 对本次 UTF-8 工作的影响

- **无影响**，反而更强：`unicode_strings` 的可用性判定依据来自 CC:T 的 **ROM 源码**（`cc-tweaked-1.20.1-forge-1.120.2.jar` 内 `rom/textutils.lua` 第 910 行 `@changed 1.106.0 Added options overload and unicode_strings option`），与加载器是 Forge 还是 NeoForge 无关。
- 版本门槛结论不变：**1.120.2 ≥ 1.106.0，选项可用**。

## 6. 后续动作

1. 下次发布基线包时，在 `05-文档` 的实机报告中把加载器改为 Forge 47.x，并附本文件的证据摘录。
2. 实机探针（M7-UTF8.3）执行时，在报告里记录 `libraries\net\minecraftforge\forge` 的实际目录名作为环境指纹。
