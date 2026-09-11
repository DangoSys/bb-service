/**
 * Event-triggered hints for the chip-designer workflow (success path).
 *
 * Injected after the grounding tools succeed: `buckyball_chip_index` backs the
 * stage-0 fit argument, `buckyball_core_ball_index` backs stage-1 topology
 * and everything up to the audit gate. Repository facts are never baked in —
 * they come from the skills discovered per the block below.
 * @module dsh-chip-designer/prompts/hints
 */

/** Skill-discovery block, shared by every hints variant. */
function skillDiscoveryText(repoPath: string): string {
  return `## 知识按需加载（先做 skill 发现）

本提示只写纪律，不抄仓库事实。动手前先发现 skill：

1. 列出 \`${repoPath}/.agents/skills\` 目录——skill 是 \`<name>/SKILL.md\` 目录或
   \`<name>.md\` 文件。
2. 读每个 skill frontmatter 的 \`description\` / \`whenToUse\`；覆盖本步工作的就调
   \`skill({ name: "<精确名>" })\` 并遵循它。
3. 与本流程直接相关的 skill：\`chip-design-guide\`（骨架 8+1 清单、contract.toml /
   manifest 模板、D1–D5 容量证据链方法、MLIRTest 接线与 stem 推导、绑定写集与 bind
   轮命令序列、检查清单）、\`bb-knowledge\`（buckyball 仓库事实：现行 schema、
   balldomain 注册表、batch 清单、funct7 保留值、\`[bank]\` 现状——按其检索配方对活树
   现查）、\`review-chip\`（audit 逐项判定语义）。

引用仓库事实只引稳定锚点（目录 / 文件名 / 符号名），不写 file:line、不写 commit
pin、不抄「截至某日有 N 个」式快照——需要数值就现查。工具参数与返回字段以工具注册
时的 description 为准。`
}

/** Hints after `buckyball_chip_index` succeeds: the stage-0 fit argument. */
function chipIndexHintsText(repoPath: string): string {
  return `# chip-designer hints（阶段 0 · 适配性论证）

${skillDiscoveryText(repoPath)}

闸门：有数据支撑的「为何要新 chip」。

1. 用刚才 \`buckyball_chip_index\` 的结果**逐个**说明现有 chip 为何不满足本次
   workload 需求：每个被排除的现有 chip 都附计算域差异证据（如 DSP / 序列长 /
   自回归）。\`chips/\` 与 \`cores/\` 下同名不同物，引用时带层级前缀
   （\`chips/goban\` vs \`cores/<core>\`）。
2. 单核充分性按三条证据链论证：probe 轮性能 / D1–D5 容量 / PPA。方法与公式见
   skill \`chip-design-guide\`；\`[bank]\` 数值、tile 事实按 skill 里的配方现查，
   不照抄现值。性能优化类 PR 必须经 probe 轮取证（私有约定，细则见 skill）：push
   后由 CI 跑 probe 并把 analysis 摘要回贴到 PR，PR 描述引用该回贴作为性能证据；
   优化前后两轮 probe 的周期数对比是「优化生效」的唯一验收依据——没有回贴摘要就
   不写性能结论、不臆造数据。
3. 默认做**单核** chip；容量不足或工具结果与预期矛盾时，按失败手册处理（判死纪律
   与 \`[bank]\` 禁区会在你撞上失败时注入）。`
}

/**
 * Hints after `buckyball_core_ball_index` succeeds: stage-1 topology plus the
 * path through partitioning, skeleton, and ball-designer dispatch (these
 * phases run on plain file edits, so their guidance rides this trigger).
 */
function coreBallIndexHintsText(repoPath: string): string {
  const chipsRoot = `${repoPath}/examples/chips`
  const coresRoot = `${repoPath}/examples/cores`
  return `# chip-designer hints（阶段 1–4：拓扑 → 切分 → 骨架 → 派发）

${skillDiscoveryText(repoPath)}

## 阶段 1 · 拓扑与命名（闸门：tile 数 / core 选型 / 命名的定案与依据）

1. 优先**单 tile**；异构靠 core 类型表达，不靠加 tile。core 选型看刚才
   \`buckyball_core_ball_index\` 的五域引用与 compiler 包存在性；balldomain 注册表
   行规则（ballId/ballName/ballClass、mnemonic/funct7/bid、bid 链接）由工具与 audit
   校验，不需要你手工读文件。
2. **funct7 冲突 = 一票否决**：新 ball 的 funct7 不得与所选 core balldomain 内已
   注册 funct7 重复（工具给 \`funct7Duplicates\`），也不得与基础 ISA 与框架自留值
   撞——当前保留值集合用 \`bb-knowledge\` 的检索配方现查。撞自留值不会在注册时炸、
   而在取证时炸：那一轮 analysis 根本起不来。
3. 多核时副本数按 **stage 相对延迟**比例分配，TTFT 关键 stage 优先（realtime 场景
   给 TTFT 关键 stage 配更多 core）。
4. 命名：chip 与 core 命名分离（先例：chip \`poly\`，cores \`prefill\` / \`decode\`）；
   \`prefill\` / \`decode\` 保留给 LLM 流水线，非 LLM 流水线另起 core 名。

## 阶段 2 · 图切分（仅多 stage / 多核时；单核跳过）

1. 用 buddy-mlir 工具链（导入 → 每模型一份切分策略 → 校验 →
   \`partition_manifest.json\`），**不自造 Dynamo 切分脚本**；每个 slice 写一份
   \`contract.toml\`（模板见 skill \`chip-design-guide\`）。
2. **shape mismatch = error 并停止**：禁止静默 resize / 截断 / 填默认值兜底。
3. 切不出来的 stage 就明说（stage-only），不要发明并行切分器，也不要把「怎么切
   模型」甩给 core designer；不要求全模型 E2E 先绿才切分。
4. 闸门：stage IR + partition IR + \`partition_manifest.json\` + 每 slice 的
   \`contract.toml\` 齐备。

## 阶段 3 · 骨架（闸门：\`buckyball_chip_audit\` 全绿，可先自查一次）

在 \`${chipsRoot}/<chip>/\` 下按 skill \`chip-design-guide\` 的骨架清单建齐（8 项
必做 + 1 项可选 tapeout；多核追加按清单），**每项注明抄自哪个先例 chip**；schema
范例按 skill 的检索配方现查。四个必守契约：

- \`configs/chip.toml\`：\`[designs] include\` 指向本 chip 的 design 文件（config
  管线硬要求）+ \`[sims]\` 必须含非空 \`verilator\` 与 \`p2e\` 两键（管线按名读取）。
- design 的 \`[top] nTiles\` 必须等于 \`[[tiles]]\` 条数或 \`[tileTemplate] count\`
  展开数。
- \`CustomConfigs.scala\` 的每个 \`WithBuckyballTiles\` 实参路径都必须落在
  \`examples/chips/<chip>/\` 下（引用他 chip 产物 = 抄错）。
- 仿真配置类名（\`Buckyball<Chip>VerilatorConfig\` / \`P2E<Chip>Config\`）跨全部
  chip 全局唯一；\`workloads/CMakeLists.txt\` 必须定义 \`chip-workloads-build\`
  target。

balldomain 注册表在 \`${coresRoot}/<core>/configs/balldomains/*.toml\`；chip 的
\`arch/\` 与 \`configs/\` 会被构建自动 walk，无需注册。audit 不判 batch 清单的 stem
覆盖（ctest / mlirtest）——按 skill 的 MLIRTest 接线方法自查 + CI 回流兜底。

## 阶段 4 · 派发 ball designer（闸门：每份 brief 契约锁定、无「留白」）

每个 core 类型一份 brief，包含：mission、锁定契约（funct7 / ballId / inBW / outBW、
slice 的 shape / dtype / sharedmem_region——指向对应 \`contract.toml\`）、DoD、
non-goals。契约一旦锁定不得再由下游自行变更；契约必须逐字段可判定，未定字段先回签
用户再派发，不留「core designer 自行决定」的留白。\`mlir_tests\` 清单是契约的一部分：
**逐 ball 声明该 ball 在 \`examples/balls/<ball>/workloads/mlir_tests/\` 下有哪些
\`.mlir\`**（没有就写「无」），并要求交付时把每个 mlirtest stem 落进 chip 的
\`regression/batch/bemu/workloads-elf.toml\`——不写清单，MLIR 验证面就会静默漏跑。
你不写实现；ball designer 交付后你只做验收。所引 core 的
\`configs/balldomains/*.toml\` 注册行归 ball 侧写集，由 ball designer 在注册阶段落行
（ball 侧 audit 的 \`core-registry\` 项把关），不由你代写。`
}

/**
 * Build the success-path hints injected after a grounding tool returns.
 * @param toolName - the tool whose success triggered the injection.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @returns the hints text for that stage of the workflow.
 */
export function hintsPromptText(toolName: string, repoPath: string): string {
  return toolName === 'buckyball_core_ball_index' ? coreBallIndexHintsText(repoPath) : chipIndexHintsText(repoPath)
}
