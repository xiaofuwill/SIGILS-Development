# B7 合成测试输入

这两份 JSONL 是离线生成的最小工厂样例。文件名和目录沿用 [B7 测试](../../02-源码/SIGILS-Web/tests/b7-merge-warning.test.tsx) 的相对路径。时间戳只是测试查找文件的键。两个样例分别表示移动管道前后，供三项合并警告测试使用。

生成方法来自完整冻结包中 `tests/rebuild_web.py` 的 `synthetic_b7`。两份文件的 SHA-256 与[冻结记录](../evidence/web-release.json)中的 `syntheticB7` 一致。这里没有使用现场回执。
