/**
 * ModelTest e2e workload playbook for the initial, chip-agnostic stage.
 * Repo facts come from `buckyball_existing_models_index`; completion from
 * `buckyball_workload_audit`. Domain knowledge loads on demand via skills.
 * @module dsh-workload-integration/prompt
 */

/**
 * Build the workload playbook with the deployment repository path.
 * @param repoPath - absolute path of the local buckyball checkout.
 * @returns the prompt section text.
 */
export function playbookText(repoPath: string): string {
  const modelsRoot = `${repoPath}/bb-tests/workloads/src/ModelTest/e2e/models/models`
  return `# Buckyball ModelTest e2e workload（初始模型适配）

把模型链接变成 ${modelsRoot}/<X>/ 下的一个新 workload，并完成两处注册。

## 知识按需加载

本 playbook 只常驻流程纪律，领域知识按需加载：

- 文件形态、\`.rax\` / \`buddy-cli\` 通路、环境前置、期望值形态、HANDOFF 五节语义：
  调 \`skill\` 工具加载 \`workload-integration-guide\`。
- buckyball 活仓库事实（模型目录清单、CMake 注册写法、\`.gitignore\` 惯例、\`build.py\`
  的 \`_MODELS\` 现状）：调 \`bb-knowledge\`，或按它的检索配方在活树上现查，不采信历史断言。

## 阶段边界

本阶段只做模型侧：

- 不写 chip 绑定三处：e2e \`models/archs/buckyball/<chip>/<Layout>/\`、bbdev \`MODEL_LAYOUT\`、
  父仓 \`bb-tests/workloads/scripts/build.py\` 的 \`_MODELS\`——属 chip-designer 的 bind 轮。
- 不跑 rushB / 仿真 / FPGA；不做 buddy-opt / buddy-translate / buddy-llc 等 lowering。
- 模型目录内的 \`<X>_CORE_COUNT\` 默认值允许且必要：它是 importer 的图切分旋钮，chip 侧
  layout 会回读，不算 chip 绑定。

## 修改范围

不超过 ${modelsRoot}/<X>/，外加两处注册：

1. \`e2e/models/CMakeLists.txt\` 的 MODEL reset 列表
2. \`e2e/models/models/CMakeLists.txt\` 的 \`MODEL_<X>_DIR\` + \`if(MODEL_<X>) add_subdirectory\`

注册点写法见 \`workload-integration-guide\`。参考目录里的 \`quant/\`、\`trace/\` 是同目录内
量化轮 / cycle-trace 轮的资产：读它、不抄它。\`specs/*.json\` + \`*Runner.cpp\` + \`codegen/\`
不是后续阶段资产，是上游那条 chip 无关的 host CPU 通路（\`.rax\` + \`buddy-cli\`）。

## 环境

所有构建与仿真都在 \`$BB_ROOT\`（即 ${repoPath}）根的 \`nix develop\` 内执行：
shell 必须从仓库根起（判据是那里有 \`sourceme.sh\`），在别处起会直接报错。进环境前的
前置检查与 tokenizer 落点见 \`workload-integration-guide\`。

## 步骤

1. \`buckyball_model_info\` → 模型元信息与文件清单（id / url / \`pipeline_tag\` /
   \`library\` / sha / \`files\`）。shape / dtype 从 \`config.json\` 与 checkpoint 本身读。
2. \`buckyball_existing_models_index\` → 选同类参考，搭目录并注册。
3. 用官方 / 原始实现准备固定输入，定期望值。主判据 = 硬编码离散期望值 + fail-hard：
   driver 算出 argmax 之类的离散结论，与目录内写死的期望比对，不符非零退出。
   MLM / 生成类没有单值离散结论时：driver 打印 argmax 落点，另配目录内跑原实现的离线
   参考脚本（\`python3 <x>-ppl.py --weights <arg0.data>\` 类形态）。逐元素容差比对不是本阶段
   主判据（属 quant / trace 轮的比对工具）；离线对拍脚本里作辅助门槛可以带容差，结论仍以
   期望值命中为准。上游没有的团队附加形态（driver 的 \`--jit-check\` 开关、配套
   \`--check\` 脚本、\`reference/\` 清单等）必须在 HANDOFF 里标明团队附加形态，不得写成
   上游形态。
4. 本地跑通。模型目录的 CMakeLists 不产可执行文件（\`*-run\` 在 \`archs/\` 侧，本阶段不碰），
   两条合法载体按形态二选一：\`.rax\` + \`buddy-cli\`（首选，chip 无关 host CPU 直跑），或
   离线对拍；哪个模型走哪条、如何现查，见 \`workload-integration-guide\`。默认 CPU；单次
   推理超过 10s（如一张图）改用本地 GPU。
5. 写 \`HANDOFF.md\`，跑 \`buckyball_workload_audit\`，必须 \`ACCEPT\`。
6. 按「交付（开 PR）」节交付。

## HANDOFF.md

放在 ${modelsRoot}/<X>/HANDOFF.md，给评审与后续阶段看：写了什么、怎么复现、本地怎么跑通、
已知限制。每条断言引用命令输出或文件路径。五个英文小节名是交付约定（audit 按此检查），
各节语义见 \`workload-integration-guide\`：

1. Artifacts
2. Canonical Reference
3. Local Run
4. Build Binding
5. Known Limitation

期望值必须写死在其中：读者不必自己跑一遍就知道「对了」长什么样。

## 交付（开 PR）

\`ACCEPT\` 之后按多 submodule 范式交付：写集提交进 e2e 子仓（buddy-examples fork）特性分支
并推送，在父仓（buckyball fork）开 PR 带这个子仓的 gitlink——模型文件只进子仓，父仓那条
diff 只是指针换人（gitlink 是什么见 \`workload-integration-guide\`）。

父仓写集规则：e2e gitlink 每个 workload 轮都带（就是本轮那一条 diff）；bbdev gitlink 仅当
bbdev \`MODEL_LAYOUT\` 确有变动才带（本阶段不写 bbdev）；\`_MODELS\` 条目属 bind 轮。所以
本阶段父仓 PR 只带 e2e 一个 gitlink。

- 子仓分支基于最新 main，只含本 workload 写集与两处注册
- 标题 / 正文写清：模型链接、本地跑通设备（CPU/GPU）、audit 结果
- \`gh pr create\` 创建；推送 / 开 PR 失败就停并报告，不要假装已交付

### 证据清单模板（本团队 verifier 契约）

这份模板是本团队与 verify-runner 的验证契约（verify-runner 从 PR 正文读），字段语义以
verify-runner 的 prompt 为准，本处跟着读；交付时（HANDOFF.md 与 \`gh pr create\` 的 PR 正文）
五项齐附。说明行以 \`#\` 开头、各自成行，不要把说明追加到字段行行尾。

\`\`\`
# 首字段，必填；取值 ∈ {workload, ball, chip}，本 playbook 只产 workload
stage: workload
# 必填：本轮 chip 目录名（= examples/chips/<chip>/ 目录名）。确实是 toy 就显式写 toy，
# 不留空、不缺省——缺 chip = PRE-FAIL。
chip: <chip>
\`\`\`

**本阶段不写的行**（写出来但占位未填 = PRE-FAIL）：

- \`phase:\` —— workload 没有合法 phase 取值，正文出现即 PRE-FAIL
- \`probe:\` / \`perf:\` / \`ball-expect:\` —— 模型未绑定，无从声明；\`ball-expect:\` 的语义门
  要求 stem 落在本轮测试集，本轮测试集为空，写了必 PRE-FAIL。这三行属 bind 轮清单
- \`round:\` 纯可选导航行；要写就写真实正整数轮次，非正整数 = PRE-FAIL

可选行不适用就整行删掉；值留 \`<…>\` 占位符 = PRE-FAIL「清单模板未填」，留空不等于没写。

清单其余三项照常附：

- 改了哪些文件：模型目录 \`${modelsRoot}/<X>/\` + 两处注册点
- 预期应跑的测试：\`bbdev\` 只在 dev shell 的 \`PATH\` 上，写 runner 实际执行的形态
  \`nix develop -c bbdev workload --build '--chip <chip>'\` → \`nix develop -c bbdev
  bebop-bemu --batch '--chip <chip> --test elf-tests'\`（本阶段模型未绑定，能列的就是该
  chip 的轻量 elf 批；模型 run stem 属 bind 轮清单）
- \`buckyball_workload_audit\` 输出摘要（必须 ACCEPT）

本轮清单不写 \`--model\` 声明行：声明形态是绑定轮的概念，语法门在 verify-runner 清单，
正文谈模型用「模型名」、不带 \`--\`，也别让 \`--model\` 顶到行首。
`
}
