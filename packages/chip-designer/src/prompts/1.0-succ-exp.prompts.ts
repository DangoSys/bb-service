/**
 * Success-experience prompt for the chip-designer workflow: what a good
 * delivery looks like once the static audit accepts the chip.
 *
 * Injected after `buckyball_chip_audit` returns ACCEPT. Carries the proven
 * delivery recipe — the PR evidence manifest, the multi-round PR contract,
 * the optional model-binding round, and how a PASS report closes the task.
 * @module dsh-chip-designer/prompts/succ-exp
 */

/**
 * Build the success-experience text for one accepted chip.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @param chip - the chip directory name the audit just accepted.
 * @returns the delivery-recipe text.
 */
export function succExpPromptText(repoPath: string, chip: string): string {
  const chipsRoot = `${repoPath}/examples/chips`
  return `# chip-designer 交付手册（${chip} 静态验收 ACCEPT）

\`buckyball_chip_audit\` 已 ACCEPT。交付 = 总结 + \`gh pr create\`（在 \`${repoPath}\`，
只含你的写集）。以下是验证过的交付形态——照此组织，别自创格式。

## PR 描述必须含「证据清单」

这套字段是**私有约定**，上游无对应物（模板见 skill \`chip-design-guide\`）：

- 改了哪些 ball / workload / 注册文件（逐条列路径）；
- 预期应跑的测试（从 CI 对齐的命令序列按改动选取子集，顺序语义 = slice 单测 →
  sharedMem 两两 → E2E；命令序列见 skill）；
- 骨架自查结论（audit 输出摘要）。

字段的机检口径在你 push / 开 PR 时会随验证清单注入——写 body 前按它逐条自查。

## 分阶段交付（多轮 PR 契约）

> **私有约定**：phase 轮次（\`skeleton\` / \`slices\` / \`integrate\` / \`bind\`）、
> 证据清单字段（\`stage:\` / \`phase:\` / \`round:\` / \`chip:\` + 预期测试列表）、
> 轮内命令集裁剪、以及验证报告的 VERDICT 回流——上游 \`check.yaml\` 里**都没有
> 对应物**，由 verify-runner 插件与 fork workflow 实现。改动它 = 改 fork 契约，
> 不是改上游。

同一 PR 顺序推送、draft 起步、末 phase 绿后 \`gh pr ready\`；每轮 push 新 commit
前先 \`gh pr edit\` 更新 PR body 里的证据清单（先更 body 再 push，CI 读当刻
body）；收到上一轮验证报告并消费后才开下一轮。轮次计划（chip 三轮）：

1. 第 1 轮 \`phase: skeleton\`：骨架（阶段 0–3 写集）落盘后推。CI 只做构建链冒烟：
   compiler build → workload build → 单个冒烟 ELF \`bebop-bemu --sim\`。
2. 第 2 轮 \`phase: slices\`：图切分与各 slice workload（阶段 2/4 写集）落盘后推。
   CI 按证据清单的 slice ELF 序列逐个 \`bebop-bemu --sim\`，**首败即停**。
3. 第 3 轮 \`phase: integrate\`：集成完成后推。CI 先查 PR 的评论 ∪ review 两面有
   没有**同 head sha** 的 slices 轮 \`VERDICT: PASS\`（过期 PASS 不算）；缺失则本轮
   先自带补跑清单里的 slices 序列（首败即停）再跑 E2E（bemu batch elf-tests），并
   在结论注明「未见有效 slices 轮 PASS，本轮自带补跑」。E2E 绿后才 \`gh pr ready\`。

## 可选第 4 轮 \`phase: bind\`（模型绑定）

绑定写集是 **chip 侧领地**（workload-integration 的 playbook 明确不写
\`archs/buckyball/\` 与 \`MODEL_LAYOUT\`），共 **四处**，少一处即红：① bbdev
\`01_build_event.step.py\` 的 \`MODEL_LAYOUT\` 增项（仅新模型键需要）；② e2e 子仓
\`models/archs/buckyball/<chip>/<Layout>/\` 目录；③ e2e 子仓
\`models/archs/buckyball/CMakeLists.txt\` 的三处条目（\`BUCKYBALL_<X>_DIR\` 变量、
\`BUCKYBALL_ALL_MODELS\` 白名单项、\`if(MODEL_<X> …)\` wiring block）；④ 父仓
\`bb-tests/workloads/scripts/build.py\` 的 \`_MODELS\` 条目（父仓跟踪的普通文件，不随
gitlink 走）。每处的确切写法、先例 chip 分流（白名单内参照 pebble、白名单外参照
poly/Gemma4）与 bind 轮命令序列见 skill \`chip-design-guide\`。

绑定**不走同 PR 轮次**：写集横跨 bbdev 与 e2e 子仓，按 skill 的多 submodule PR
范式单独开 PR（两个子仓各开特性分支 → 父仓 bump gitlink + \`.gitmodules\` +
\`_MODELS\` 条目）；merge 层轮内命令集 = workload build → kernel build → 逐模型
stem 的 \`bebop-bemu --sim --pk\`。绑定验收不由本插件 audit 判——按 skill 的检查
清单逐项自查，CI 回流兜底。

## 收尾：PASS 才算完

交付后任务**不是**立即结束。验证结果以 **PR 评论**回流（verify-runner 会话执行
白名单内的 bbdev 命令后回贴）：**PASS** = \`gh pr review\` 通过 + 证据（跑过的命令
与结果）。任务收尾：把 PR 链接、audit 结果与验证证据写进最终总结，PASS 才收尾。
\`chip:\` 字段取值 = \`${chipsRoot}/\` 下的目录名（\`examples/cores/\` 下的同名目录
是 core、不算 chip）。FAIL 报告到手时，失败手册会随该轮 bash 结果注入。`
}
