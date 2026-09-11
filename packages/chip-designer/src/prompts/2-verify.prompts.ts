/**
 * Verification prompt for the chip-designer workflow: the checklist the
 * delivery must survive before the round can be called done.
 *
 * Injected around delivery bash commands (`git push`, `gh pr create` /
 * `gh pr edit` / `gh pr ready`): the verify-runner machine-check reads the
 * PR body at push time, and any field violation short-circuits the whole
 * round into `VERDICT: FAIL` without running a single command.
 * @module dsh-chip-designer/prompts/verify
 */

/**
 * Build the pre-delivery verification checklist.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @param command - the delivery command that triggered the injection.
 * @returns the verification checklist text.
 */
export function verifyPromptText(repoPath: string, command: string): string {
  const chipsRoot = `${repoPath}/examples/chips`
  return `# chip-designer 交付验证清单

交付命令：\`${command}\`

在宣布本轮交付完成之前，逐条核对并修掉任何不满足的项：

1. \`buckyball_chip_audit({ chip, capacity? })\` 已 \`result === 'ACCEPT'\`——任一检查
   项 fail 即 REQUIRES FIX，没有 ACCEPT 不允许交付（无降级开关）。
2. PR 只含你的写集（\`${chipsRoot}/<chip>/**\` + bind 轮的 bbdev / e2e gitlink 与
   配套文件）；\`gh pr create\` 在 \`${repoPath}\` 执行。
3. PR body 证据清单字段齐备：\`chip:\`（必填，\`${chipsRoot}/\` 下的目录名）、
   \`phase:\` ∈ {skeleton, slices, integrate, bind}、\`stage: chip\`、\`round:\`
   正整数、预期测试列表、audit 输出摘要。
4. 先 \`gh pr edit\` 更新 body 再 push（CI 读当刻 body）；上一轮验证报告已消费才
   开下一轮。

## 机检字段口径（verify-runner 机检把关）

违规即 \`[manifest]\` PRE-FAIL、验证会话直接短路成 \`VERDICT: FAIL\`，一轮命令都
不提交；以机检为准，模板按 skill 的最新形态填：

- \`chip:\` 必填，取值 = \`${chipsRoot}/<chip>/\` 的目录名；\`examples/cores/\` 下的
  同名目录是 core、不算 chip。
- \`phase:\` ∈ {skeleton, slices, integrate, bind}；\`stage: chip\`；\`round:\` 正整数。
- **注释必须独占一行，不写行内 \`#\` 注释**：字段值按「到行尾为止」匹配——
  \`chip: toy  # 必填\` 一度解析结果为 \`chip\` 缺失。别赌解析器替你剥尾巴。
- **不用的可选行整行删掉**：留 \`<…>\` 占位 = 没填表，机检 PRE-FAIL；
  \`- 改了哪些文件\` 这类人话条目不受此限，管的是 \`probe:\` / \`perf:\` /
  \`ball-expect:\` 与 \`--model\`。
- \`--model <模型键>\`：整行一条、一个模型一行；\`[binding]\` 只认这种行——命令
  序列里带的 \`--model\` 不算声明。漏写 = 绑定带着零执行覆盖过闸。
- \`probe:\` 相位白名单 = 无 phase / \`c-bemu\` / \`bind\`（skeleton / slices /
  integrate 轮的 plan 根本不生成 probe 步骤）；\`perf:\` 只带一个 stem token，配对
  规则按仪器分相（rtl 轮对 \`--pmctrace\` 自产的 pmc-evidence，c-bemu / 无 phase
  轮须有同 stem 的 \`probe:\` 行，bind 轮豁免；skeleton / slices / integrate 禁写）；
  \`ball-expect:\` 逐 stem 写期望执行的大写 mnemonic——probe 轮零事件（空流）时它
  就是该 stem 记 PASS 还是 FAIL 的分界，所以只写在会产 probe 步骤的轮。三条细则与
  \`perf:\` / \`ball-expect:\` 的完整语义见 skill。

以下两条**不在 verify-runner 机检范围**，照填但把关口径不同：

- \`exclude: <stem> — <理由>\`：理由必须非空（静默排除与没排除同罪）；现无任何机检
  消费该行，由 verifier 对照清单与实物人工兑现。
- \`capacity:\` 块：复算义务在 coding 侧 \`buckyball_chip_audit\` 的
  \`core-capacity-fit\`——\`peakBanks\` 必须等于本块 \`Σ(concurrent×cols)\`（region
  排除项不计入）；\`cols\` ∈ [1,32]；region 排除写在 region 行末
  \`[exclude="<理由>"]\` 字段位，理由为空被拒——**它不是行首 \`exclude:\` 关键字**
  （后者只服务 mlirtest stem），两种写法不要混用。

交付命令全部实际成功后才报告交付状态；失败按失败手册处理（停止并把命令与 stderr
原样写进总结）。`
}
