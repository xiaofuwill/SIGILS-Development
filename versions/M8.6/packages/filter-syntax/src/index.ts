/**
 * Documentation-level grammar contract for SIGILS v4.3 filters.
 * This package intentionally does not normalize or rewrite user expressions.
 */
export const FILTER_SYNTAX = {
  expression: "OR groups separated by |; terms inside a group are ANDed by unquoted whitespace.",
  quoting: "Double quotes preserve whitespace and | inside a term. Backslash escapes the next character.",
  negation: "A leading ! negates a term. For package addresses, !# is the blacklist form.",
  packageAddress: "#<Create Glob pattern> matches a Create package address; # alone matches blank addresses.",
  legacyAddress: "addr:<text> retains legacy case-insensitive address substring matching.",
  glob: {
    star: "* matches zero or more characters.",
    question: "? matches exactly one Unicode code point.",
    characterSet: "[abc] matches one listed character; [a-z] matches a range; [!abc] negates a set.",
    alternatives: "{north,south} matches one alternative; nested brace groups are unsupported.",
    escape: "Backslash escapes Glob metacharacters.",
    limits: "Pattern limit: 256 UTF-8 bytes; 256 tokens; 64 expanded alternatives.",
  },
  matching: "Create address matching is case-sensitive and symmetric: the stored package address and filter address may each contain a Glob expression.",
  safety: "If an item is identified as a Create package but its address metadata is unavailable, address filters fail closed.",
} as const;

export interface FilterExample { name: string; expression: string; meaning: string }
export const FILTER_GUIDE: readonly { title: string; hint: string; examples: readonly FilterExample[] }[] = [
  {
    title: "基础名单",
    hint: "留空全部放行。& 后写物品 ID 中冒号右边的部分，例如 minecraft:iron_ingot 写成 &iron_ingot。默认按包含匹配。",
    examples: [
      { name: "白名单", expression: "&iron_ingot", meaning: "只放行 ID 含 iron_ingot 的物品。" },
      { name: "黑名单", expression: "!&iron_ingot", meaning: "排除 ID 含 iron_ingot 的物品。" },
      { name: "并列白名单", expression: "&iron_ingot|&gold_ingot", meaning: "用竖线 | 分隔，命中任一项就放行。" },
      { name: "并列黑名单", expression: "!&iron_ingot !&gold_ingot", meaning: "用空格分隔，命中任一项就排除。" },
    ],
  },
  {
    title: "组合过滤",
    hint: "空格表示「且」，竖线 | 表示「或」。先判断每组内的条件，再看是否有任一组成立。! 只反转紧跟它的条件。",
    examples: [
      { name: "同时满足", expression: "@minecraft &iron", meaning: "模组名含 minecraft，物品 ID 也要含 iron。" },
      { name: "白名单加排除", expression: "&iron !&iron_ore", meaning: "放行 ID 含 iron 的物品，但排除含 iron_ore 的物品。" },
      { name: "多组并列", expression: "@minecraft &iron_ingot|@create &zinc_ingot", meaning: "两组分别判断。模组条件只作用于同一组。" },
      { name: "并列地址", expression: "#warehouse|#factory", meaning: "放行送往 warehouse 或 factory 的包裹。" },
      { name: "只放行其他包裹", expression: "#* !#warehouse !#factory", meaning: "先限定为包裹，再排除这两个地址。" },
    ],
  },
  {
    title: "特殊过滤",
    hint: "@ 查模组，$ 放在开头查标签，~ 查 NBT 哈希。# 查 Create 包裹地址，区分大小写。地址不可读的已识别包裹不通过正反地址条件。",
    examples: [
      { name: "模组白名单", expression: "@create", meaning: "放行模组名含 create 的物品。" },
      { name: "模组黑名单", expression: "!@create", meaning: "排除模组名含 create 的物品。" },
      { name: "标签 $", expression: "$forge:ingots/iron", meaning: "标签名含 forge:ingots/iron。请换成实际标签。" },
      { name: "NBT 哈希 ~", expression: "~a1b2", meaning: "哈希含 a1b2，不查询 NBT 内容。" },
      { name: "显示名", expression: "Iron", meaning: "按显示名查找「Iron」，结果受游戏语言和可用名称影响。" },
      { name: "地址白名单", expression: "#warehouse", meaning: "只放行地址匹配 warehouse 的包裹。" },
      { name: "地址黑名单", expression: "!#warehouse", meaning: "排除匹配 warehouse 的包裹。普通物品也能通过。" },
      { name: "空地址", expression: "#", meaning: "只放行地址为空或全是空白的包裹。" },
      { name: "含空格的地址", expression: "\"#Main Depot\"", meaning: "用英文双引号保留地址中的空格或竖线。" },
      { name: "旧式地址", expression: "addr:warehouse", meaning: "地址包含 warehouse，不区分大小写，不用通配符。" },
    ],
  },
  {
    title: "高级匹配",
    hint: "物品 ID 等字段用 Lua 模式：^ 限定开头，$ 限定结尾，都不是必填。# 地址用另一套通配符，包裹和过滤条件两边都可使用。",
    examples: [
      { name: "限定开头", expression: "&^stone", meaning: "匹配 stone 和 stone_bricks，不匹配 redstone。" },
      { name: "限定结尾", expression: "&stone$", meaning: "匹配 stone 和 redstone，不匹配 stone_bricks。" },
      { name: "精确匹配", expression: "&^stone$", meaning: "冒号后的部分必须恰好是 stone，不限模组。" },
      { name: "完整 ID", expression: "@^minecraft$ &^iron_ingot$", meaning: "精确匹配 minecraft:iron_ingot。" },
      { name: "Lua 任意长度", expression: "&^iron.*ingot$", meaning: "以 iron 开头、ingot 结尾，中间可有任意数量的字符。" },
      { name: "任意长度 *", expression: "#north-*", meaning: "north- 后可接零个或多个字符。" },
      { name: "单个字符 ?", expression: "#crate-?", meaning: "crate- 后恰好一个字符。" },
      { name: "字符集合", expression: "#box-[abc]", meaning: "末尾为 a、b、c 中的一个。" },
      { name: "排除集合", expression: "#box-[!ab]", meaning: "末尾为一个字符，但不能是 a 或 b。" },
      { name: "候选与范围", expression: "#{north,south}-[0-9]", meaning: "north 或 south 后接短横线和一位数字。花括号不能嵌套。" },
      { name: "转义", expression: "#box-\\*", meaning: "用反斜杠把星号当作普通字符。" },
    ],
  },
];

export const FILTER_EXAMPLES = FILTER_GUIDE.flatMap(section => section.examples);
