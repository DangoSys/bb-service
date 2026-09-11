/**
 * Hints prompt: success-path guidance for the initial, chip-agnostic
 * ModelTest e2e stage. Injected after a successful grounding tool call
 * (`buckyball_model_info` / `buckyball_existing_models_index`).
 * @module dsh-workload-integration/prompts/hints
 */

/**
 * Build the hints prompt with the deployment repository path.
 * @param repoPath - resolved absolute path of the buckyball checkout, or the symbolic `$BB` token when unresolved.
 * @returns the prompt text.
 */
export function hintsPromptText(repoPath: string): string {
  const modelsRoot = `${repoPath}/bb-tests/workloads/src/ModelTest/e2e/models/models`
  return `# Buckyball ModelTest e2e workload 提示（初始模型适配）

任务：把模型链接变成 ${modelsRoot}/<X>/ 下的一个新 workload，并完成两处注册。

## 技能发现（先做这个）

1. 列出 ${repoPath}/.agents/skills 目录——技能是 \`<name>/SKILL.md\` 目录或 \`<name>.md\` 文件。
2. 读每个技能的 frontmatter \`description\` / \`whenToUse\`。覆盖本任务的技能用
   \`skill({ name: "<exact-name>" })\` 加载并遵循：
   - \`workload-integration-guide\`：文件形态、\`.rax\` / \`buddy-cli\` 通路、环境前置、
     期望值形态、HANDOFF 五节语义、两处注册点写法。
   - \`bb-knowledge\`：buckyball 活仓库事实（模型目录清单、CMake 注册写法、\`.gitignore\`
     惯例、\`build.py\` 的 \`_MODELS\` 现状）——按它的检索配方在活树上现查，不采信历史断言。
3. 技能内容由仓库维护（.dsh/skills 子模块），不要凭记忆内联技能内容。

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

参考目录里的 \`quant/\`、\`trace/\` 是同目录内量化轮 / cycle-trace 轮的资产：读它、不抄它。
\`specs/*.json\` + \`*Runner.cpp\` + \`codegen/\` 不是后续阶段资产，是上游那条 chip 无关的
host CPU 通路（\`.rax\` + \`buddy-cli\`）。

## 环境

所有构建与仿真都在 \`$BB_ROOT\`（即 ${repoPath}）根的 \`nix develop\` 内执行：
shell 必须从仓库根起（判据是那里有 \`sourceme.sh\`），在别处起会直接报错。进环境前的
前置检查与 tokenizer 落点见 \`workload-integration-guide\`。

## 步骤

1. \`buckyball_model_info\` → 模型元信息与文件清单（id / url / \`pipeline_tag\` /
   \`library\` / sha / \`files\`）。shape / dtype 从 \`config.json\` 与 checkpoint 本身读。
2. \`buckyball_existing_models_index\` → 选同类参考，搭目录并注册。
3. 用官方 / 原始实现准备固定输入，定期望值（判据形态见 \`workload-integration-guide\`）。
4. 本地跑通（合法载体见 \`workload-integration-guide\`）。默认 CPU；单次推理超过 10s（如一张图）改用本地 GPU。
5. 写 \`HANDOFF.md\`，跑 \`buckyball_workload_audit\`，必须 \`ACCEPT\`。
6. 按交付前核对清单（verify 提示）开 PR。`
}
