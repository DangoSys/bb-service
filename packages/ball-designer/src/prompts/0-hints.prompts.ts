/**
 * Success-path hints for the ball-designer workflow, injected after the
 * read-only grounding tools (`buckyball_ball_index` / `buckyball_isa_occupancy`)
 * succeed: skill discovery comes first, then the stage-0 contract lock and the
 * stage map. Prompt content stays Chinese by plugin-family convention.
 * @module dsh-ball-designer/prompts/hints
 */

/**
 * Build the hints prompt with the deployment repository path.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @returns the hint text.
 */
export function hintsPromptText(repoPath: string): string {
  const ballsRoot = `${repoPath}/examples/balls`
  const coresRoot = `${repoPath}/examples/cores`
  return `# Buckyball 新 ball 设计 · 推进提示

盘点工具已返回仓库事实。动笔画代码之前，按序做三件事：

1. **skill 按需加载**：列出仓库的 \`.dsh/skills/\` 目录（skill 是 \`<name>/SKILL.md\` 目录或 \`<name>.md\` 文件），读每个 skill frontmatter 的 \`description\` / \`whenToUse\`，覆盖当前工作的就调 \`skill({ name: "<exact-name>" })\` 并遵循它。本流程相关：
   - \`ball-design-guide\`：设计方法论与模板——选码规则、ISA 宏与 ctest 模板、bemu 指令文件形态、RTL wrapper 模板、core 侧接线五处、MLIRTest 三件套、stem 生成链、验证报告的 7 个失败模式与日志五层、证据清单模板；
   - \`bb-knowledge\`：buckyball 仓库事实——funct7 保留区、balldomain 注册表布局、回归清单格式、LLVM fork 的冻结 intrinsic 枚举；
   - \`review-ball\`：交付前的 ball 评审。
   引用仓库事实只引稳定锚点（目录路径 / 文件名 / 符号名），不背行号、不背 commit pin、不背数值——需要时按 skill 里的配方在活树上现查。skill 由仓库维护，内容与模板以 skill 为准，此处不复制。
2. **阶段 0 · 契约锁定**（闸门：五问全部有书面答案——来自 brief 的引用记账，缺项的标注待确认；契约未定不写代码）。本会话可能是 headless dispatch（无法与用户对话）：brief 已含某问的答案时**直接引用 brief 原文，并在阶段 0 输出中逐条记账**（标明哪条来自 brief）；只有 brief 缺项时才标「待确认：第 N 问」，不得为凑齐五问自造语义：
   1. 算子语义（做什么、边界行为）；
   2. ISA 字段与 shape 来源（mset / 指令立即数如何编码 iter / bank / shape）；
   3. 元素宽度与每 iter 读 / 写足迹（16B 行还是 64B 行）；
   4. 非法输入表（全链同一套检查，fail-hard）；
   5. 输出布局（tile / dense-pack / zero-fill）与命名一致——col vs group 这类词不能二义；改名要同步 ISA 宏 / emu / compiler / ctest / 回归 TOML 一起改。
   契约项与实证（工具输出 / 现有工件）冲突时，先回签用户再动笔，不得自行取舍。选码规则（ballId / funct7 / inBW / outBW 的约束与保留区现查）在 skill \`ball-design-guide\` 阶段 0 与 \`bb-knowledge\`；盘点用 \`buckyball_ball_index\`（现有 ball 与注册现状）、选码用 \`buckyball_isa_occupancy\`（funct7 占用图——注意 \`freeRanges\` 只表示「未被认领」，选码前保留区另查）。
3. **阶段地图**：契约 → ctest（gold = ctest 语义，软件 expected 是唯一真值）→ bemu golden model → RTL → 注册与集成（含最小 compiler 集与 MLIRTest）→ \`buckyball_ball_audit\` 静态验收 → \`gh pr create\` 交付。每个阶段都有闸门；闸门未达成不得进入下一阶段。**本流程的阶段顺序与上游 ball-align 的 Phase 编号不是一一对应**（上游把 compiler 放 Phase 2、把 MLIRTest 交付清单放 Phase 5；本流程把两者都收进**注册与集成**阶段），理由是执行模型不同：本插件会话**没有任何执行工具**，compiler 接线与 MLIRTest 的成败只能在注册之后由 CI 那侧回答——注册表行没落地时，方言 TD 该不该被 core 编译、stem 该登记进哪张清单都无从判定。上游 Phase 4「先 bemu 后 RTL」的验证次序不因阶段重编号而改变。

ball-align 硬规则照抄：删死字段或立即赋予唯一含义，不留「以后再说」；寻址跟随 mvin/mvout / bank row width、不自造 stride（常见 bug：把 16B 行当 64B）；容量（max* / bank 深度）用当前 config 的可测边界，small tests 绿之前不提限。

ball 的注册路径以 core 的聚合配置 \`${coresRoot}/<core>/configs/default.toml\` 的 \`balldomain=\` 指向的那份注册表现读为准（发现漂移即报告，不囤反例）。ball 目录在 \`${ballsRoot}/<ball>/\`。`
}
