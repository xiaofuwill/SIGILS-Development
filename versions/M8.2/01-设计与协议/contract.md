# SIGILS M8.2 · 第一轮契约（普通物品）

2026-12-18 · 此文记录实现，不是 M8.1 兼容指南。实际收发见 [wire-samples.json](../03-测试与验收/wire-samples.json)，含隔离 LABX 测试数据，不含用户工厂。分配、存档和监控由 CC 执行；网页不提供调度时钟。

## 1. 建立会话

- V2 分帧保持不变。SessionCreate / SessionRejoin / SessionJoin 请求及成功响应带 stockPolicy:1、distributionPolicy:1。FactoryGet 成功响应须再验证两项。缺能力时停止而非退化成独立管道；旧握手关闭码 4009。工作流：加入 → 获取有效快照 → 编辑 → 等匹配 reqId 的回执；断线重连后重新同步。只面向 M8.2 配套三端，不迁移旧存档。
- factory.distributions 是对象字典，非数组；无组发送 {}。独立于原有 factory.groups（物理槽位容器）和本地画布区域。V2 磁盘和全量快照都包含此字段；仅底层加载缺字段时允许为空，不据此承诺跨版本可用。

## 2. 写入

下面示例要求工厂已存在 a、b、c 三条有效管道。完整可复现建管与建组批次、非法批次及失败原因在样例文件中。

~~~json
{
  "type":"DistributionAdd", "reqId":"iron-1", "v":2, "distributionId":"dist:iron",
  "distribution":{
    "name":"铁锭", "mode":"weighted", "enabled":true, "limit":60, "intervalTicks":0,
    "members":[{"pipeId":"a","weight":1},{"pipeId":"b","weight":2},{"pipeId":"c","weight":3}]
  }
}
~~~

- DistributionEdit 用相同结构**完整替换**，不是 edits 补丁。暂停只改完整组中的 enabled，不改各管道。DistributionDel 只传信封及 distributionId；删除组不删管，原启用管道回到独立路径。上述请求均可放在 BatchRequest.requests，子项不带 v，按顺序引用已经存在的管道。以最终状态验证优先级、保留和引用；不合法或落盘失败不发布任何一项。
- ID 为非空字符串，排除 _t、__proto__、constructor、prototype；组名非空且最多 24 个 BMP 字符（最多 72 个 UTF-8 字节，不含 emoji 等增补字符）。除成员外不允许额外运行字段。limit 整数 0..2147483647 件/轮，intervalTicks 整数 0..72000 刻（20 刻约一秒）。配置 0 不加限，运行余额 0 停发。
- 2..64 个有序成员，各有非空 pipeId 和整数 weight 1..10000，非比例模式也必须提供 weight。管道不可重复或跨组复用，来源相同、目标不重复且不为来源、优先级相同，stockItem 与 reserve 一致。仅有效普通物品槽；不支持流体和包裹。balance 每管配置同一有效 ID、0 < refillBelow < refillTo。管道启停、间隔、限额、过滤、补货及来源保留继续生效。组员可跨画布区域。
- 成功 ConfirmationResponse 带 diff 数组，每项 distributions[id] 为 [新组] / [0,完整新组] / [0,0,0]。删除成员时同一项可能还有 pipes；不足两条自动解散并返回 dissolvedDistributionIds 和 message。拆机需像现有 machineDetach 一样在同批先解组后重建以保持归属。拒绝时 ok:false；断线或超时视为未知，不盲目重发。组写入成功却缺对应增量时前端冻结写入并要求重新同步。

## 3. 调度与故障

一个 CC 循环一份组预算。按全局优先级、物理冲突图处理，在首个启用成员处串行执行整组，屏蔽所有成员的独立执行，含暂停、图构建回退。无关普通管仍可按原批次并行。每次尝试组和单管间隔都需到期；准备时开始计算下次尝试时间，不补跑错过的轮次。候选库存来自本轮物理快照；过滤选择取并集，来源扣保留；再按组剩额、成员剩额、补货缺口和可用库存取小值。预占后仅按实收扣账。单次成员发送最多 128 次物理推送，触顶不承诺搬空大仓。

| mode | 决策 |
|---|---|
| roundRobin | 从游标开始找可用者，零回执跳过；本轮第一个正回执后结束，下轮从其下一位开始。公平单位是机会。 |
| equal | 对本轮可用数量向下整除，余数留在来源，不建立虚拟余货。未用完整份额仅在剩余可用者间重新均分。100/3 先各 33，余 1；不新增时仍留 1，再补 2 后各发 1。若组限小于可用人数且人数不变，将持续等待；应提高限额或改轮询。 |
| weighted | 以权重计算整数份额和小数差额，实际回执结算；按候选成员集合保留舍入修正。部分接收/堵塞释放未收份额，缩小集合重算，不为故障期积欠。 |
| balance | 仅对有补货资格且库存可知者，按指定库存/refillTo 从低到高排序，同值按成员顺序。每轮按准备时的满足率排序，不逐件重排。 |
| overflow | 按配置顺序尝试，下一轮重新从第一位开始，不自动选择销毁目标。 |

确认零接收不等于目标满，部分接收不冒充全额，未知结果仅记此前已有确认的数量并终止本组本轮。改组/暂停时不追加新调用。快照不跨轮复用。不提供跨控制器锁或外部程序同时改库存时的原子保证。平均和比例的精确验收以单物品、持续可用、无附加约束为准。

## 4. 只读监控

MonitorGet 传 v:2、reqId、groupIds:[] 即可获取所有管和分配组；groupIds 指库存摘要的容器而非分配组。MonitorSample.distributions[id] 返回 enabled、state、available、total、recent5、recent60、members；有序成员行含 pipeId、state 和同三计数。单位件，近 5 秒均速 = recent5 / 5，建议实际占比 = 成员 recent60 / 组 recent60，分母为 0 时显示无样本。设定占比为权重/全员权重和（仅 weighted）。

available 是最近一轮有资格的候选数（扣除本轮已观察零接收），并非保证能接收的实时数量。状态包括 idle、moving、waiting、unavailable、paused、disabled、missing、error、empty、filtered、satisfied、reserved、blocked。waiting 为综合等待，第二轮如要细分轮询/额度/间隔，需要扩充原因字段，不可自行猜测。使用原有管道短窗时钟，按确认量计数，采样不触发调度。组统计和单管统计独立，不能以单管历史合成组总量。

配置落盘；重启清零组游标、时间、舍入差和计数。更改模式、成员顺序/数量、权重或端点时建立新统计周期；仅改名、组限额、组间隔、暂停恢复或画布位置不重置累计。解散后重建是新组。组配置和运行态均不进入管道设置剪贴板。
