/**
 * Failure-experience prompt for the chip-designer workflow: the playbook for
 * audit rejections, dead-end capacity arguments, failed delivery commands,
 * and CI FAIL reports.
 *
 * Injected after `buckyball_chip_audit` returns REQUIRES FIX (or errors),
 * after a failed delivery bash command (`git push` / `gh pr …`), and after a
 * failed build-ish bash command (which this plugin never should have run).
 * @module dsh-chip-designer/prompts/fail-exp
 */

/**
 * Build the failure playbook.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @param operation - the failed operation (audit call or bash command), when
 *   the triggering context carries one.
 * @returns the failure-playbook text.
 */
export function failExpPromptText(repoPath: string, operation?: string): string {
  const coresRoot = `${repoPath}/examples/cores`
  return `# chip-designer 失败手册

失败的操作：${operation ?? '（见上一条工具结果）'}

按失败的形态对号入座：

## audit REQUIRES FIX / 容量证据链不通过

1. audit 单一模式、无降级开关：任一检查项 fail 即 REQUIRES FIX。逐项按 detail 修，
   修完重跑 \`buckyball_chip_audit\`，不得绕过、不得自行宣布等价通过。
2. **排除档纪律**（唯一带此语义的检查 = \`core-capacity-fit\` 的 region 级）：排除
   写在该 region 行末的 \`[exclude="<理由>"]\` 字段位；**理由为空 = 不接受**（静默
   排除与没排除同罪）；capacity 块全部 region 被排除 = 该块未判任何东西，**直接
   fail**——全排除不等于通过。
3. **判死纪律**：容量证据链在按「先优化再判死」的分片尝试之后仍不满足，或证据
   表明单核不足且超出你的能力范围——直接宣布构建失败并给出证据，报告格式 =
   **需求 vs 上界两个数 + 已尝试的分片参数 + 结论**，**全流程退出**（不进阶段 1、
   不产骨架、不发 PR）。不得改写成「先建骨架再说」，不得硬上。
4. **不得为「塞得下」偷改 \`${coresRoot}/<core>/configs/memdomains/*.toml\` 的
   \`[bank]\` 数**（\`num\`/\`width\`/\`entries\` 一个都不行）：那是 arch 层领地，全链
   （参数推导 → chip.pb → 注册表 → Scala 全局配置）都从这份 TOML 派生，改动 = 全链
   重跑，改出来的容量不是本 chip 能交付的容量。容量不足的正当出路只有两条：换
   core / 换拓扑，或按上一条判死退出。

## push / gh pr create / gh pr edit 失败

任一失败即停止，把失败的命令与其 stderr 原样写进最终总结；交付状态只以命令实际
成功为准。不得用重试刷屏代替诊断：先读 stderr 归因（权限 / 网络 / 分支保护 / body
机检 PRE-FAIL），机检 PRE-FAIL 按验证清单的字段口径逐条改 body。

## 本插件不执行任何构建 / 仿真

你不运行任何构建 / 仿真 / 回归，不轮询任务，不回读仿真日志。如果刚才失败的是
构建类命令，说明偏离了流程——集成顺序与预期结果写进 PR 证据清单即可，实际执行
发生在 CI 触发的 verify-runner 会话里：slice 单测绿 → sharedMem 两两互通 → E2E。
回归 TOML 随 binary 产出逐步增长；暂不支持的单测只在 batch TOML 里排除、保留其
CMake target（排除是可逆的，删 target 会连带丢掉可恢复的测试资产）。

## 验证报告 FAIL 的消费循环

**FAIL** = 一份结构化失败报告，包含：失败命令、日志 tail、疑似归因、nextest
JUnit 解析。下一轮以报告的失败命令 + 日志 tail + JUnit 清单为修改输入**定位
修复**，改动落在报告指向的失败点上（性能热点以 CI 回贴的 probe analysis 摘要为准；
原始 trace 在 \`${repoPath}/log/<时间戳>-*-bemu-*/bdb.ndjson\`，格式见
\`bb-knowledge\`）→ push 更新 PR → 等待下一轮验证，**循环直到 PASS**。

**归因决策树入口**（拿到失败报告先问一个问题：bemu 过了吗？）：

- bemu 过 / RTL 挂 → RTL 问题（时序 / DPI 走
  \`${repoPath}/.agents/skills/waveform/\`；跨层不一致（RTL ↔ bemu ↔ golden）走
  \`${repoPath}/.agents/skills/ball-align/\`）；
- bemu 挂 → 先修语义（golden model / 分发链），RTL 之前的一切先放一边。
  （与 ball 设计 Phase 6 同源：先 bemu 后 RTL。）

**性能优化轮次（家族条款）**：每个优化轮次在 PR 描述写明三段——根据上轮 probe 的
哪个热点（funct + 周期数）改了什么、预期哪项指标改善、验证依据；细则（analysis
空流的注记边界、\`--pmctrace\` 对账规则）见 skill \`chip-design-guide\`。性能证据
只认 CI 回贴的 probe analysis：没有回贴摘要就不写性能结论、不臆造数据。`
}
