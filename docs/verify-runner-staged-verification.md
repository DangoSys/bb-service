# verify-runner 分阶段验证（路线图 ④ 实现规格）

> 单一事实来源：《探索文档》`docs/buckyball-design-exploration.md`（§3 ball 流程、§4 chip 流程、
> §7 CI 架构、§9 上游缺陷与外部约束、§11 verify-runner 规格、§12 路线图）、状态快照
> `docs/SESSION-STATE.md`（当时的《放行计划》`docs/ci-verify-rollout.md` 已随计划全部执行完毕
> 归档删除）。本文是路线图 ④
> （按 diff 裁剪测试 + 失败归因）的实现任务书，供全新 agent 自包含执行。**「自包含」的对象是执行
> 程序 = `packages/verify-runner/src/prompt.ts`**（读它就能跑完一轮验证）；本文与《分阶段交付》之间按
> 「一份规范文本 + 一处指针」分工（见 §2.2 的轮内集表），文内指针不破坏这一自包含性。

## 0. 目标与现状

verify-runner 已 E2E 跑绿（fork `mctang985211-coder/buckyball` PR #1，runner `amax`），但验证内容
只有一层：固定跑 `bebop-bemu --batch --chip <chip>`（chip 从证据清单提取；改造前的
`verify-runner/src/prompt.ts` pin `e098f2a` 曾自述「按 diff 裁剪是后续增强，本期不做」——历史，
现行判定见 §2.1）。

本任务让验证内容**按阶段分化**（workload / ball / chip 三类 PR 各跑各的命令集），并引入
**分层门禁**（merge 层快、complete 层重）。骨架（触发/headless/VERDICT 门禁/PR 回贴）
不动。

## 1. 依据与提案的边界（写给实现者：哪些可以信，哪些要存疑）

**有项目实物/一手依据**（可直接引用）：

- ball 流程 C→bemu→compiler/mlir→RTL、bemu 与 RTL 递进互证：$BB/.agents/skills/ball-align/SKILL.md（上游 pin 子模块，见 §2.0）。
- chip 验收 slice 绿→sharedMem 两两→E2E：$BB/.agents/skills/chip-designer/SKILL.md；
  命令序列见《探索文档》§4.6。
- 维护权划分（设计师原话）：chip 维护上层 bemu 与编译器；ball 维护自己的 bemu、
  compiler pass、RTL。⇒ chip PR 验 compiler build + bemu；ball PR 验 ball bemu + verilator。
- 全链顺序 config install → compiler build → workload clean/build → bemu batch → verilator：
  $BB/.github/workflows/check.yaml:123-156
  （`Build compiler and workloads` → `bemu ELF batch` → `bemu PK batch` → `verilator batch` 四个 step）。
- 回归批测机制：regression/batch/<backend>/workloads-{elf,pk}.toml 被 bebop batch 消费；
  该 toml 是 batch lane 的唯一过滤器，实物不存在时 batch 步骤必然空跑/失败（goban/poly 无
  regression 目录，multi-rocket 无 pk 清单）。
- UVM 侧事实：`uvm --run` 是上游 pebble 的现役门禁（regression.yml:141 选 pebble、:181 跑
  `bbdev uvm --run`），只是需要 VCS/urg，故本验证面有意排除；`uvm verilog` 在 pin 上无路由
  （api/steps/uvm 只有 build/run）。

**本文的设计提案**（实现后可调，错了改配置即可）：

- 分层门禁（merge=bemu / complete=verilator）——两层的实测时长档不在本文复制：merge 层与
  phase 轮次的基线、complete 层的首跑与重跑数字，唯一承载处是《分阶段交付》§2.4 与 §6.5；
  complete 层的**手动 dispatch** 约束见 §2.3。
- 阶段→命令集映射表（§2）——仓库里不存在，是本任务新建。
- UVM/PPA（VCS/DC）不进本验证面——需 VCS/urg license，保持手动；这不是「uvm 是死路」：
  `uvm --run` 恰是上游 pebble 的现役门禁（regression.yml:141,181），只是不在本面内。

## 2. 设计：CI 判定块与命令序列（2026-09-06 判定代码化重述）

### 2.0 上游对照物索引（本契约的 compliance 基准）

本文与《分阶段交付》里所有「对齐上游」的条款，对照物固定为下列实物（不再以 fork 分支或
演练记录为准）：

| 对照物                                       | 取值                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 本契约用它做什么                                                                                  |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `DangoSys/buckyball` main                    | `9bb40565`（2026-09-07 现读 `origin/main` 仍是它，本契约的对照点固定在这一 sha）。**状态陈述的时效**：曾写的「fork main 已经 PR #20 同步上游」只在 PR #20（`b3f4b6f0`，2026-09-06）当时成立，此后 fork 侧 main 又并了 PR #21-#26，到 2026-09-07 本机 `main` 已是 `9a9cd7cf`（= 上游 + 81 个 fork 侧提交），「同步」不再是现状。它当初要担保的那一件事仍然成立、且只担保这一件：`check.yaml` 在 `9bb40565` 与 `9a9cd7cf` 上是同一个 blob（`dcaf1d58`，2026-09-07 实测），故下两行的 workflow 行号两侧通用 | chip 清单、regression 目录、examples 树结构的 ground truth（按 `9bb40565` 取，不按 fork HEAD）    |
| `.github/workflows/check.yaml` @9bb40565     | chip-check job：matrix `:57-89`（toy `:66`、pebble `:71` enable_rushb=true）、命令链 `:123-156`、rushB 段 `:158-173`、JUnit 检测/发布/上传 `:175-207`（glob 在 `:181`）                                                                                                                                                                                                                                                                                                                                  | bbdev_plan 命令字面量的唯一事实源；范围裁决的依据                                                 |
| `.github/workflows/regression.yml` @9bb40565 | 84a2fd85 引入、c38ac503 扩至 379 行；`gate` + 5 作业 DAG（eval-area-power / verification / fpga-bitstream / fpga-check / eval-performance），`verification` 作业 `:138-148` 选 chip、`:181` 跑 `bbdev uvm --run`                                                                                                                                                                                                                                                                                         | 证明 uvm --run 是 pebble 现役门禁（本面有意排除），并给出 eval-performance 侧 model_layout 的归属 |
| `bbdev` 子模块                               | `7cb39e5`（= 父仓 HEAD 记录的 gitlink，2026-09-07 现读；`bbdev/bbdev` 脚本 blob 与旧 pin `90560b4` 逐字节相同，故下列行号两 pin 通用）：`WORKFLOW_COMMANDS` `:31-112`；`_parse_sub_args` `:310-348`；quoted 校验 `:270-273`；script 模式退出码 `:515-577` + `:579-736`                                                                                                                                                                                                                                   | 白名单与调用形状的事实源（本文所有 bbdev 行号按此 pin）                                           |
| `bebop` 子模块                               | `6e389513`：`src/nodes/bemu/src/trace/itrace.rs:13`（NDJSON 行格式）+ `src/nodes/bemu/native/ffi.rs:839`（ball-op 唯一 itrace 触发点）+ `ffi.rs:1205-1256`（`--pk` 分支：pk 内存布局/trap handler/satp）；PMCTRACE 在 `src/nodes/lib/rtl-trace/src/pmctrace.rs`（RTL 侧）                                                                                                                                                                                                                                | trace 形态与 probe 零事件判据的事实源                                                             |
| `buddy-examples`（e2e 子模块）               | `8f73458`：`models/archs/buckyball/` 只有 goban/pebble/poly；`CMakeLists.txt:13-17` 对无布局 chip 直接 FATAL_ERROR；`pebble/LeNet/CMakeLists.txt:1,151`（riscv64-linux-gnu-g++ + `-static`）                                                                                                                                                                                                                                                                                                             | (chip,model) 布局存在性判定与 `--pk` 必要性的事实源                                               |
| `.agents/skills` 子模块                      | `df200963`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | coding 侧 playbook 对照（见下方 pin 文本过期点）                                                  |

**pin 文本过期点**（skills@df200963 上逐条实测的**真实**过期处，引用 skills 前先过这一遍）：

- `check/SKILL.md:10` 仍写「Default `chip=toy`」——与本契约的 chip 必填不符（判定侧条文见 §2.1
  第 2 条，此处不重述其失效史）。
- `check/SKILL.md:11` 与 `:33`、`verify/SKILL.md:12` 把 balldomain TOML 写成
  `examples/chips/<chip>/configs/tiles/cores/balldomains/`——该路径在 `9bb40565` 上**不存在**；
  实物是 core 侧 `examples/cores/<core>/configs/balldomains/`（toy 实测：`default.toml` +
  `balls/`），chip 侧只有 `examples/chips/<c>/configs/designs/tiles/*.toml`（tile 档，不是
  balldomain）。照抄这条路径会把注册写到一个不被消费的位置。
- `ball-align/SKILL.md:7` 与 `:14` 把 `docs/superpowers/ball-dev-guide.md` 称作 source of truth /
  canonical guide——docs 子模块（pin `74d5881`）里**没有 `superpowers/` 目录**，该文件全树零命中，
  是死链；ball 契约的一手依据只能落到 skills 文本自身与 `examples/` 实物。

另注（免得再长出假锚）：初稿曾在这一节写「skills 文本另以 `.claude/skills/...` 路径自述（上游
84a2fd85 起已迁到 `.agents/skills`）」，该断言在 pin `df200963` 的全树 grep 下**零命中**——
`.claude/skills` 自述根本不存在，故已从本节删除。总口径不变：引用 skills 时按上游实物为准，
不得照抄过期文本。

**MCP-first 的适用面**：skills 里「build/sim only via MCP、不得直调 bbdev CLI」
（`ball-align/SKILL.md:10`、`chip-designer/SKILL.md:6`、`verify/SKILL.md:6`）是 **coding 侧
skill 的纪律**。上游自身的 CI 全部走 CLI（check.yaml / regression.yml 逐条
`nix develop -c bbdev ...`），因此该纪律**不适用于 CI 会话**：本 verifier 的形态是「经封装
工具触达 bbdev CLI」，与上游 CI 同源，不违反 MCP-first 的原始意图。

阶段判定已代码化：stage/phase/chip/绑定三态/slices 轮 PASS 证据/perf 轮上轮取证，全部由 CI
确定性脚本（`packages/verify-runner/scripts/` 下 infer-stage.mjs / validate-manifest.mjs /
binding-check.mjs / slices-verify.mjs / probe-loop-check.mjs **五脚本**，纯 node 零依赖）判定，
作为判定块注入任务 prompt；verifier 消费注入值，不再自行推断。三处分工：本文与《分阶段交付》= 契约文本事实源；`packages/verify-runner/src/prompt.ts`
= 执行程序事实源；命令字面量唯一事实源 = `$BB/.github/workflows/check.yaml`（chip-check job
:123-156，由 bbdev_plan 消费对齐），本契约不复述命令字面量。

### 2.1 阶段识别（CI 判定块注入 + verifier 消费）

**判定侧（CI）**：bb-verify.yml 的「Deterministic verdict inputs
(stage/manifest/binding/slices/perf)」步骤（step id `verdict_inputs`）在持久化根 prepare
之后运行五脚本（检出树 = PR head），判定块五段按**注入序**附加进 task-prompt.md——该序 =
同一步里 `node "$SCRIPTS/…"` 五行的**书写序**（infer-stage → validate-manifest →
binding-check → slices-verify → probe-loop-check，下面的条目编号即按此序；步骤名/脚本名
稳定，行号不锚，会随提交漂移。段名与这五行一一对应，就是下面 1→5 条各自「（… →
`[段名]` 段）」里那个名字；五段枚举的全文只有一处 = prompt.ts 节首那条，本文与《分阶段交付》
都按编号指过去，不各自再抄一遍）；
脚本非零退出 = 判定管线故障 → job 红（宁红不假绿）。

1. **stage 推断**（infer-stage.mjs → `[stage]` 段）：证据清单 `stage:` 声明（declared）×
   diff 路径票（inferred）→ effective。路径票规则：
   - `examples/balls/<name>/` → ball；
   - **ball 写集归属**（ball PR 注册必触的接线路径归 ball 写集，不作 chip 证据）：
     `examples/chips/<c>/regression/**`（regression TOML 接线）、
     `examples/cores/<c>/configs/balldomains/**`（balldomain TOML 接线）、
     `examples/cores/<c>/compiler/**`（ball compiler 接线：core 的方言聚合
     `Dialect/Buckyball/<Core>Buckyball.td`、`Transforms/CMakeLists.txt` 源列表、
     `Transforms/LegalizeForLLVMExport.cpp` 的 per-ball dispatch、`Conversion/LowerBuckyball/*`
     pattern 与 `src/CMakeLists.txt` 的 dialect 目录表）→ ball。
     **依据 = 上游自己的 ball 接线形态**（`fa1e6092` Int8AddBall、`83e857ec` Int8MulBall
     两支 commit 的 core 侧写集正是这五处）；新 chip 轮不受影响——它必然同时携带
     `examples/chips/<c>/` 定义级路径，chip 票仍在。
     演练 round-3 PR #24 实证：只豁免 `src/CMakeLists.txt` 时，带 core 接线的 ball PR 被推成
     chip，`phase: c-bemu|rtl` 对 chip 非法 → 落回 v1 全批基线，**rtl 轮的 verilator 面
     永远跑不到**（假完成的形状）。
   - chip stage 只在定义级路径成立：`examples/chips/<c>/` 与其余 `examples/cores/<c>/` 路径；
   - `bb-tests/workloads/`（含 ModelTest）→ workload；
   - 其余路径（bbdev/、arch/、bebop/、docs、纯 gitlink bump）不带票。
   - 声明与推断不一致时不静默选边：effective = 最宽一级（chip > ball > workload），冲突行
     注入判定块。
   - 同一段还注入 `compilerTouched`（写集是否触及 `examples/balls/<b>/compiler/**` 或
     `examples/cores/<c>/compiler/**`，函数 `touchesCompilerWriteSet`）。**判定粒度 = PR 累计写集，
     不是本轮**（注入行上把这句写明了）：verifier 原样传给 `bbdev_plan`。**哪些相位据此前置
     config install → compiler build（以及 skeleton 恒定前置、bind 不追加这两条例外）＝消费侧第 4 条
     那份相位清单，此处不复制**；相位清单的规范文本 = 本文 §2.1 消费侧第 4 条（prompt.ts 同编号条目
     已压缩为指向 ci-verification-guide 的消费口径，不再逐字承载该清单），改动在那里发生。**为什么要有这个门禁**：理由的规范文本唯一 = prompt.ts
     「编译器接线」条那句（此处不重述其因果链，一句指过去）。
2. **清单 schema 校验**（validate-manifest.mjs → `[manifest]` 段）：`stage:` 必填且 ∈
   {workload, ball, chip}；`chip:` 必填——**「缺省 toy」这条 v1 假设已在此处废除，全文其余各节
   一律按正向的「chip 必填」读**；缺该字段或树上无 `examples/chips/<chip>` 目录 = PRE-FAIL，
   且目录在检出树存在
   （只看 `examples/chips/<chip>`——`examples/cores/` 是 core 不是 chip）；
   `phase:` ∈ 该 stage 合法集（ball: c-bemu|rtl；chip:
   skeleton|slices|integrate|bind；workload 无 phase 维度）——取值非法或与 stage 不匹配 =
   PRE-FAIL；`round:` 须为正整数；`probe:` **声明行**须为 `probe: <stem> <分钟>` 形态、`perf:`
   声明行须为 `perf: <stem>` 单 token、`ball-expect:` 声明行须为
   `ball-expect: <stem> <MNEMONIC>[,<MNEMONIC>…]`（stem 的语义门与完整规范见 §2.2
   「ball-expect 字段规范」条）——声明行 = 行首的 `probe:`（可带 bullet / backtick 装饰，
   与 `manifest.mjs` 收集 probes 的正则同一口径；该装饰前缀已抽成 `manifest.mjs` 的 `DECOR`
   常量，被 probe/perf 的语法闸门与 probe-loop-check.mjs 的取证行正则逐字共用，即
   「取证行正则与 `field()` 同口径」的实际含义），散文句子中途提及 `probe:` 字样不是声明行、
   不判违规（演练 round-3 PR #23 的误判实证：一句
   "and no \`probe:\` line applies" 让合法清单吃了 PRE-FAIL）；
   **模板残留先判**：`probe:` / `perf:` 的值仍是 `<stem>` 这类 `<…>` 占位符时判
   「清单模板未填」（`<stem>` 是模板占位符，须替换为本轮实际的 binary stem）——模板错误就是
   它自己的裁决，不再叠加派生的语法/仪器投诉；
   **probe 行的相位白名单**：`probe:` 只允许声明在会消费 probe 步骤的相位——`ball/c-bemu`、
   `chip/bind`、无 phase（v1 基线）（= `manifest.mjs` 的 `PROBE_PHASES`，`bbdev_plan` 侧同名
   常量按契约同步）；其余相位（`ball/rtl`、`chip/skeleton|slices|integrate`、workload）里
   `bbdev_plan` 根本不生成 probe 成对步骤，声明了一轮也不跑，故直接 PRE-FAIL（旧口径是静默
   丢弃：清单作者以为自己买了取证、实际什么都没跑，下一轮也拿不到对照基）。清单声明的模型目录
   须在检出树存在。
   任一违规 → 判定块注入 PRE-FAIL 行（会话短路回贴 FAIL，不烧
   全批）。无 `phase:` 声明是合法形态 = v1 全批验收基线，仅成本更高。
   `capacity:` 块**不由 CI 机判其内容**（三句归属见 §2.2 末「容量与排除档」
   与消费侧规则第 10 条）：它是 coding 侧 `buckyball_chip_audit` 的输入、由该 audit 复算，而
   **该 audit 由 coding 会话自己跑、自己把输出摘要贴进 PR body（属 accept 门禁），CI 既不执行
   audit，判定块里也没有任何 audit 内容**——五个确定性脚本没有一个解析 `capacity:` 字段值。
   所以 verifier 看不到「注入的 audit 摘要」这种东西，它能看到的是**同一份 PR body 里 coding 侧
   自贴的那段摘要**（pr-context.json 的 `body` 本来就在任务 prompt 里）；义务 = 清单声明了
   capacity 块时把两者逐条对照，例如清单写了 capacity 块而那段摘要里没有 `core-capacity-fit`
   的对应结论 → 属清单与实物不符。
   2b. **性能轮声明**：`perf: <stem>` 的语法与**可满足性**由 validate-manifest.mjs 按取证仪器判
   （单 token；对照基只能来自本相位实际会产出的取证行）：`ball/rtl` 轮 = pmc 仪器（plan 给该
   stem 的 verilator sim 追加 `--pmctrace`，取证本轮自产，**不要求**同 stem 的 `probe:` 行）；
   `c-bemu` / 无 phase 轮 = probe 仪器（**须有**同 stem 的 `probe:` 行，否则 cycles 取证无从
   产生、delta 无从可判）；`bind` 轮照旧豁免（probe 步骤由已绑定模型的 stem 序列生成，不必逐
   stem 声明）；白名单外的相位既不产 `probe-evidence` 也不产 `pmc-evidence` → PRE-FAIL。
   违规 = PRE-FAIL；上轮对照数据由 probe-loop-check.mjs 注入（见 5 条）。
3. **绑定三态判定**（binding-check.mjs → `[binding]` 段）：以检出树三源实物为准——
   ① MODEL_LAYOUT 键（取 `bbdev/api/steps/workload/01_build_event.step.py:35`，即 workload
   构建步实际消费的那份——它同时是 `workload --build --model` 的闸门（按 §2.0 的 bbdev pin
   `7cb39e5`：:166 查表、:175 判 (chip,model) 布局；旧 pin `90560b4` 上是 :165/:174，
   bertsmall 那一行 MODEL_LAYOUT 项把两者之间整体下移了一行）；上游另有
   `api/steps/regression/scripts/model_layout.py` 服务
   eval-performance，不在本验证面，故本面只看前者）；② e2e `archs/buckyball/<c>/<layout>/`
   目录；③ `build.py::_MODELS` 条目——输出
   三态：豁免：无模型写集 / 豁免：模型未绑定 / 覆盖必做。注册残缺（三源不齐）或检出树存在
   清单未声明的绑定 → PRE-FAIL。change list 是必查的第二通道（gitlink 写集在父仓 diff 只
   显示子仓指针，fork 演练记录 PR #7 lesson）。
   **(chip,model) 布局存在性**：声明了 `--model` 且检出树
   `e2e/models/archs/buckyball/<chip>/` 整目录缺失时，直接给 PRE-FAIL
   「上游布局缺失」（上游 e2e@8f73458 只有 goban/pebble/poly 三个 chip 布局，
   `archs/buckyball/CMakeLists.txt:15` 对该情形是 FATAL_ERROR），不再落到「豁免：模型未绑定」
   这种不可归因的形态。
4. **slices 轮 PASS 证据**（slices-verify.mjs → `[slices-gate]` 段）：仅清单声明
   `phase: integrate` 时查——PR comments ∪ reviews 两面检索首行 `VERDICT: PASS`、同
   phase=slices 且报告内 head sha 与当前 head 相符的报告，输出 applicable/found；补跑决策
   在 verifier 侧（见消费侧规则）。**这项核对的前提 = 那份 slices 轮报告自己写了 head sha**：
   写它的义务在回贴侧（见本节末「回贴必带 head sha」条），判定侧只读不写——报告里没有那 40 位串，
   `found` 就只能给 false，此时不得归因为「slices 轮没跑过」，要归因到「上轮报告没带 head sha」
   这条回贴缺陷上。
5. **perf 轮上轮取证（按仪器分相）**（probe-loop-check.mjs → `[perf-gate]` 段）：仅清单声明
   `perf: <stem>` 时 applicable=true。机器可读取证行共四种形态，**一行只属于一个仪器**：
   `probe-evidence: <stem> cycles=<N>`；`probe-evidence: <chip>/<stem> cycles=<N>`（多 chip
   PR 的防串台形态）；`probe-evidence: <stem> cycles=none (instrument-not-applicable)`
   （零事件轮的哨兵行，见 §2.2 覆盖面契约的零事件分级）；`pmc-evidence: <stem> calls=<n>
elapsed_avg=<x> elapsed_max=<y> elapsed_min=<z>`（rtl 轮）。行的识别口径与 `manifest.mjs`
   的 `field()` 同（`DECOR` 前缀：行首空白、bullet、反引号装饰皆容忍），但键名、字段顺序、
   `none` 哨兵的括号不容忍；**疑似取证行而拼写不合严格式的，不静默丢弃**——note 点名条数与
   原文，并给出可接受的严格式。
   对照基按相位选仪器：`rtl` → `pmc-evidence.elapsed_avg`；`c-bemu` / `bind` / 无 phase →
   `probe-evidence.cycles`。**另一仪器的行照录为参考，永不顶替对照基**（`cycles` 与
   `elapsed_avg` 不是同一个量，跨仪器相减在契约上禁止，见消费侧第 9 条）。
   「最新」是**时间序**而非数组尾：comments 带 `createdAt`、reviews 带 `submittedAt`，两面按
   各自时间戳合成一条时间线后取最新命中（gh 返回的两个数组各自成序，拼接后的「尾巴」不是 PR
   的时间序，会取到陈旧轮次）；标了本清单 chip 的行优先于未标 chip 的行，被该优先级压掉的
   更新行数照实写进 note，不藏。无时间戳的历史按最旧处理并计入 note。
   输出（**键位恒定**，每轮全打，不适用的仪器取 `（无）`，消费方不必按相位猜块形）：
   applicable / perf / phase / instrument / prev-found（**本仪器**有没有对照基）/
   prev-cycles（`none（零事件哨兵：仪器不适用）` 时即哨兵）/ prev-sentinel / prev-pmc /
   prev-elapsed-avg / prev-budget（上轮该 stem 的 probe 预算分钟数，取自同一份回贴里的
   `probe:` 声明行；查不到记 `unknown`，不猜；`rtl` 轮没有 probe 步骤、没有预算可比，记
   `不适用（pmc 仪器无 probe 预算）`，消费侧第 9 条的「预算不可比」分支在该值上不触发）/ baseline（= 既无对照基也无哨兵）/ note。
   另一仪器的行不进对照基字段，只在 note 里以「只作参考，不作对照基」出现。delta 判定在
   verifier 侧（消费规则第 9 条与 §2.2「probe 回路机械化条款」）。
   证据行的唯一出处是 verifier 自己的 probe 回贴（`cycles` = `analysis.txt` 的 `span_cycles`
   原值，`bbdev/api/steps/bebop/bemu/scripts/bemu_analysis.py:195-200`），所以闭环不需要
   coding 侧手工填数。

**消费侧规则（verifier 行为契约，与 prompt.ts「CI 判定块消费（硬约束）」的同编号条目口径一致
（逐字措辞以注入会话的 prompt 为准）；编号 = 注入序（五段枚举的全文 = prompt.ts 节首那条，判定侧的段名对应关系见上面 1→5 条的段名），
条目里的段名与判定块段名一一对应）**：

1. 判定块是机器产物，**直接消费，不得重新判定** stage/phase/chip/绑定；结论（PR 评论与最终回答）首段照录判定值。
2. `[manifest]` 或 `[binding]` 段含 `PRE-FAIL` 行 → 判定块已给出终局：不提交任何 bbdev 任务，直接向 PR 回贴 `VERDICT: FAIL` + PRE-FAIL 原因，
   最终回答首行 `VERDICT: FAIL`。
3. `[stage]` 的 `effective` 即执行 stage；`conflict` 非「无」时结论照录冲突行。
4. `[stage]` 的 `compilerTouched` 照录传给 `bbdev_plan`，不自行按 diff 重新判定。它是 **PR 级**判定而非本轮级（判的是本 PR 累计写集是否触及 `examples/balls/<b>/compiler/**` 或 `examples/cores/<c>/compiler/**`）：true = 本轮凡消费编译器产物的相位（无 phase 基线的非 chip stage、c-bemu、rtl、slices、integrate）一律前置 config install → compiler build（skeleton 轮本就恒定前置，
   bind 轮不消费编译器产物故不因此追加）——编译器构建的成败只在门禁轮内产 VERDICT，会话外的 Provision 预热不承载它。
5. chip 取值 = `[manifest]` 的 chip（清单必填字段，不存在缺省假设）。
6. `[manifest]` 的 phase 为「无（v1 全批验收基线）」时按无 phase 基线执行，仅成本更高，结论注明。
7. `[slices-gate]` applicable=true 且 found=false → integrate 轮先自带补跑 slices 序列（清单 stems 传入 bbdev_plan），结论注明「未见有效 slices 轮 PASS，
   本轮自带补跑」； found=true → 直接跑 integrate。
8. 注入值与检出树实物矛盾（如清单 stem 的 binary 不存在）→ 该 stem FAIL，归因「证据清单与实物不符」，不静默改跑别的测试；检出树（PR head）是唯一 ground truth。
9. `[perf-gate]`（第五段判定块）的消费拆成四条（9a 仪器 / 9b delta / 9c 预算 / 9d 对照基缺失），
   条文见 §2.2「probe 回路机械化条款」（该段与 prompt.ts 消费侧第 9 条四条口径一致）。
10. `[manifest]` 的 `capacity:` 块是清单侧主张：其算术复算义务在 coding 侧的 audit（`buckyball_chip_audit`，属 accept 门禁：由 coding 会话自跑、把输出摘要贴进 PR body，CI 不执行 audit、判定块也不注入任何 audit 内容），CI 判定块不机判该字段；
    verifier 的义务只在**清单声明存在时**：把该声明与 PR body 里那份 audit 输出摘要逐条对照——一致即照录，不一致即属清单与实物不符（检出树 = PR head 是唯一事实源）→ 该主张 FAIL，
    归因「证据清单与实物不符」，一律不自行重算。

**串行语义（与 prompt.ts 口径一致）**：串行语义分两层：**同 chip 串行 = 工具级守卫**——同一 chip
已有运行中任务时 submit 直接抛错，先 status 取前一个任务的终态再重试；**跨 chip 互斥 = CI
作业级**——由 workflow 的 `concurrency` 组 + 持久化根 flock 承担（与上游
.github/scripts/ci_repo_lock.sh 的 concurrency+flock 双保险等价），本工具不做跨 chip 判定。

**回贴必带 head sha（与 prompt.ts「回贴（gh）」节口径一致）**：

- 回贴与最终回答各含一行 `head sha: <headRefOid 原值>`（PASS 与 FAIL 两份报告都要，取本会话 pr-context.json 的 `headRefOid`，40 位十六进制，不缩写、不改大小写、不写 commit 标题）——integrate 轮的 `[slices-gate]` 靠「报告内 head sha == 当前 head」认前序 slices PASS，缺这行的报告永远进不了那次检索，等价于本轮没出过结论；这一行就是那项核对的实物。

### 2.2 覆盖面契约与命令序列

命令序列由只读工具 `buckyball_bbdev_plan` 单表生成（参数签名与返回形状见 prompt.ts
「工具纪律（硬约束）」第一条，此处不重复），未知 stage/phase 组合直接抛错；
`skippedLanes` 按实物裁剪 batch lane，`skippedProbes` 记录「声明了 `probe:` 却没落成本轮成对步骤」
的 stem 与原因（不静默丢弃，两者都在结论里照录、不算失败）。verifier 逐项喂给 submit，不手工
拼装、增删或改写（全部经 bbdev 三件套，禁止裸调；probe 步骤的 `--log-dir` 占位符须先按 plan 的
note 回填，未回填的命令在 submit 的参数校验层就被拒绝）。

**轮内集表（唯一规范文本 = 《分阶段交付》§2.2，含「预期反馈」列）**：本文不再复制那张表——
表的列形状（stage / phase / merge 层轮内集 / 预期反馈）与逐行取值以《分阶段交付》§2.2 为准，
改动只在那一处发生。本处只留**不属于那张表**的三条裁决：

- 轮内集只述集合内容，命令字面量以 `check.yaml` 为准（§2.0）；
- `probe:` 只在「c-bemu / bind / 无 phase（带 models）」三种轮内集里落地（§2.1 的相位白名单），
  其余行的 `probe:` 声明在清单层就 PRE-FAIL，到不了这里；
- batch 类命令（bemu elf/pk 批、verilator elf 批）额外受本节末「batch lane 可用性闸门」裁剪。

`<c>` 取值 = 判定块注入的 chip（清单必填，消费规则见 §2.1）。layer 语义的规范文本唯一 =
prompt.ts「工具纪律（硬约束）」末条那条 layer 条（含两层的定位与实测/预估时长），本文不复制
其中任何数字——实测时长档是随轮次漂移的量，抄一处就多一处会过期的地方；本面自己的提案依据见
§1，实测记录见《分阶段交付》§2.4。rushB lane 不在验证面（check.yaml :158-173 的 rushB 批跑不属于
bbdev_plan 生成空间，merge/complete 两层均不覆盖）。

**probe 回路机械化条款（与 prompt.ts 口径一致，逐字措辞以注入会话的 prompt 为准）**：

`[perf-gate]` 的消费拆成四条，每条钉一个注入键（9a 仪器选择 = `instrument`；9b delta 义务 =
`prev-found`；9c 预算不可比 = `prev-budget`；9d 对照基缺失的两种形态 = `prev-sentinel` +
`baseline`）。四条各是独立门禁，缺一不豁免其余：

- 9a（`instrument`·仪器选择）：`[perf-gate]` 是本会话的性能轮门禁（清单声明 `perf: <stem>` 时 applicable=true），对账**按仪器分相**：注入的 `instrument` 行给出本轮仪器——`rtl` 轮 = `pmc-evidence` 的 `elapsed_avg`（对照注入的 `prev-elapsed-avg`），`c-bemu` / `bind` / 无 phase 轮 = `probe-evidence` 的 `cycles`（对照注入的 `prev-cycles`）；键位恒定（两仪器的 `prev-cycles` / `prev-pmc` / `prev-elapsed-avg` 每轮都注入，不适用的一侧取 `（无）`），另一仪器的行只在 `note` 里作参考。**禁止跨仪器相减**：`cycles`（bemu 侧 span_cycles）与 `elapsed_avg`（RTL 侧 pmctrace elapsed）是两个不同仪器的量，任何一侧的数字都不得拿去减另一侧——delta 只在同一仪器、同一相位的两轮之间成立。
- 9b（`prev-found`·delta 义务）：prev-found=true → 本轮报告必须含该 stem 的**同仪器** delta（写成 `cycles: <prev> → <now>（Δ …）` 或 `elapsed_avg: <prev> → <now>（Δ …）`），缺 delta 即该 stem FAIL，归因「性能结论无证据」——不得用「明显变快」之类无数字措辞顶替；负 delta（变慢、elapsed 变大）同样必须如实写成回退，不得只报改善、不得把回退改写成「符合预期的取舍」。
- 9c（`prev-budget`·预算不可比）：注入的 `prev-budget`（预算门禁只属 probe 仪器：`rtl` 轮的 pmc 仪器没有 probe 预算，注入值为 `不适用（pmc 仪器无 probe 预算）`，不触发本条）与本轮清单声明的预算不一致（含 `unknown`——没有预算事实就是不可比，不假设同预算）→ 报告写「预算不可比，本轮不作性能结论」，改善与退化都不许写。
- 9d（`baseline` + `prev-sentinel`·对照基缺失的两种形态）：baseline=true → 报告注记「本轮为 baseline」，不判 FAIL（没有对照数就不许写优化生效结论）。prev-sentinel=true（上一轮是零事件哨兵行）→ 本轮既没有对照基也不是 baseline，结论照录「上轮仪器不适用（零事件哨兵），本轮无同仪器对照基」，不得自称 baseline。
- probe 轮 log-dir 回填（命令唯一入口的执行细则）：plan 为每个 probe stem 生成成对两步——`bebop-bemu --sim … --pk --itrace --mtrace` 与 `bebop-bemu --analysis '--chip <c> --log-dir <PROBE-LOG-DIR:<stem>> --itrace --mtrace'`。第二步的 `<PROBE-LOG-DIR:<stem>>` 是占位符：第 1 步 status 到终态（success 或 budget 到点的 cancelled）后，用 `buckyball_bbdev_probe_logdir({chip, stem, simStartedAt})` 取回本轮唯一的绝对路径，只替换该占位符后 submit——不得手工 glob、不得整条重写 analysis 命令、不得改其余参数。占位符未回填就提交、或该工具零候选／多候选歧义而抛错 → 该 stem FAIL，归因「probe log-dir 未找到」，不得猜。
- **取证行形态（机器可读，一行一仪器）**：`probe-evidence: <stem> cycles=<span_cycles>` （probe 仪器 = c-bemu / bind / 无 phase 轮）· `probe-evidence: <stem> cycles=none (instrument-not-applicable)`（零事件哨兵行）· `probe-evidence: <chip>/<stem> cycles=<N>`（多 chip PR 的防串台形态）· `pmc-evidence: <stem> calls=<n> elapsed_avg=<x> elapsed_max=<y> elapsed_min=<z>` （pmc 仪器 = rtl 轮）。四形的行首装饰（缩进空白、`-`/`*` bullet、成对反引号）检索侧容忍，
  键名与字段顺序不容忍；一轮只贴属于本轮仪器的那一行，跨仪器补行 = 伪造对照基；probe 仪器的数字行（含零事件哨兵行）必须在**同一份回贴**里另带一行本轮清单的 `probe: <stem> <分钟>` 声明——下一轮的 `[perf-gate]` 只从命中那条取证行的同一份回贴里读 `prev-budget`，缺这行下一轮就恒判 `unknown` = 「预算不可比」恒触发；取证行本身没有预算字段，这行补不出来也不得猜。

**性能闭环家族条款（与 prompt.ts 口径一致；本插件家族与 verify-runner 的扩展，上游无对应物）**
（措辞分相：条款中间那句「这三段是下一轮 PR 的**应当项**」是本验证面的口径——CI 判定块不承载
它；coding 侧的两个 playbook（`ball-designer` / `chip-designer`）在同一位置写「**必做项**」，
因为那边有自查闸门承载。两处措辞的对应关系以本文件与两个 playbook 的正文为准；原来核对
这份对应的 `contract-sync-check.mjs` 机检已随基线对齐验证退役，条款核对改由 review-verify
skill 与人工复核承担。）：

- **性能优化迭代契约（家族条款）**：每个优化轮次在 PR 描述写明三段——根据上轮 probe 的哪个热点（funct + 周期数）改了什么、预期哪项指标改善；CI 回贴的 analysis 非空（funct 周期占比 / mean_rows / bank_depth / 矩阵指令 (M,N,K) 直方图）时，这三段是下一轮 PR 的**应当项**（本验证面无机判承载，见下条）；analysis 为空流（host fallback 形态）时只准注记「性能仪器不适用」，不得写任何性能结论；emu 周期估算（ball 自己的 `latency`）只与 RTL 实测周期数对账——bemu 侧 `span_cycles` 就是这些 `latency` 的累加和（`ffi.rs:824-826` 累进 `bemu_clk` → itrace 的 `clk` → `bemu_analysis.py` 求差值和），拿 `latency` 与它对账是恒等式、永不触发，不得当成一项检验汇报；只有 `--pmctrace` 的 elapsed（回贴的 `pmc-evidence` 行）独立测量了 `latency` 主张的量，估算与它的偏差超一个数量级上报为遗留风险；没有上轮 probe 证据的优化声明视为无证据，不臆造。性能闭环是本插件家族与 verify-runner 的扩展，上游无对应物。
- **三段式的承载（verify 侧条款）**：上面那条家族条款的三段（热点 → 改了什么 → 预期指标）落在
  coding 侧的 PR 描述上，本验证面对它**无机判承载**——判定块五段没有一段判它，CI 也不读 PR 描述的
  这三段，所以家族条款在本 playbook 里按**应当项**表述（coding 侧插件的同一条款按其自查闸门自述为
  必做，那是 coding 侧的纪律，不是本面的门禁；两处措辞差一个词是刻意的）。报告可以在「遗留风险」里
  注明「本轮 PR 描述未给三段」，但**不得**因缺三段判 FAIL，也不得把「三段齐全」当作性能证据。
  有承载的只有取证行与同仪器 delta（「CI 判定块消费」第 9 条），两者才是门禁项。

**probe PASS 的语义限定（2026-09-06 补）**：bind 轮（及任何带 probe 语义的轮）的 PASS 只回答
「(chip, model) 通路 + 前向数值」，不回答「全部用例功能收敛」——结论必须显式写
**「功能收敛未证，需 complete 层或更长预算补全跑」**。带该限定的轮次不构成《分阶段交付》的
收尾资格（收尾判据 = 功能收敛已由某一层证明：batch / complete 全跑，或跑到终态的 sim）。

**容量与排除档（coding 侧 audit 承载，CI 不判）**：阶段 0 的容量证据链把单核上界写成可机判的
主张——事实源 `examples/cores/<core>/configs/memdomains/default.toml` 的 `[bank]`
`num`/`width`/`entries`（core 级私有、bank 不并池；某 core 的 `[bank]` 形状坏只把**该 core**
的条目落成 `bank: null` + `bankError`，读到 `null` 即本 core 容量事实缺失，不得当 0 补数），
`rowB = width/8`，判据 D1 `lines ≤ cols×entries`、D3
`Σ(concurrent×cols) ≤ num`（上游 `assign-physical-banks` 只判这一维）、D4 算子自身 shape
谓词。D2 `1 ≤ cols ≤ 32` 的**上下界来自两处不同实物**：上界 32 = `MemISA.scala:19` 的
mset `require(args.columns >= 0 && args.columns <= 32)`，下界 1 =
`BaseAssignPhysicalBankPatterns.cpp:24-25` 的 `if (row <= 0 || col <= 0) → "invalid bank
shape"`——下界不得记到 MemISA 头上，MemISA 自己允许 `columns == 0`，而 `cols=0` 只是「整池」
的口头简写，本闸按**不可行**判。D5 共享池外溢按 RTL 实物形态复判：槽集合从私有池的
`bankNum` 变成 `bankNum × nCores`（`SharedMemBackend.scala:30` + `SharedMem.scala:10-12`），
**每槽深仍等于 `bankEntries`**（`SramBank.scala:24`）——外溢换来的是更宽的槽集合、不是更深的
槽，故 D1 一字不变，只有 D3 的槽位上界重算；`[sharedMem] entries` 只是申报值，那份 flat
`SharedMem` 模块没有实例化点，不得拿它当每槽深度。D5 的 tile 只取**设计链解析出的 tile
文件**（不是 `configs/designs/tiles/` 目录里的任意一份，目录扫描只作设计链没解析出 tile 时的
兜底），且**同一 core 的每一个承载 tile 都须 `enable = true`**（兄弟 tile 开了不算数；
goban 9 份 tile 里 `16core`/`8core`/`4core-private-1bb` 三份是 false，写「goban 各 tile 均
true」= 事实错误；pebble 与 toy 全部 tile 为 false），单核 tile 的共享池槽数与私有池同为
`bankNum`，不扩容。**验证面条文**：c-bemu 面不建模共享池（`bebop` 的 bemu `emu/bank/` 只镜像
`PrivateMemBackend.mappingTable`，`is_shared` 只存在于 RTL 侧 DPI/trace），所以外溢结论只能到
RTL 面取证，不得声称 bemu 已验证。清单侧语法
与 `buckyball_chip_audit` 的 `capacity` / `excludes` 参数、以及 `core-capacity-fit` /
`chip-mlirtest-coverage` / `exclusion-accounting` 三个检查项见《分阶段交付》§2.3 与本仓
`chip-designer` playbook；排除档分**两条 lane、各归各的检查**（stem 级 `exclude: <stem> —
<理由>` 只服务两个 mlirtest 检查；capacity 的排除写在 region 行末的 `[exclude="<理由>"]`
字段位，以 `capacity:<region>` 键并入记账），接受条件是「有 `—` 分隔且理由非空」且「被**拥有
它的那个**检查消费」，两者之一不满足即 fail（静默排除与没排除同罪）；记账分母按**去重后**的
stem 计（重复行只记 note），若拥有该排除的检查已因结构缺陷早退，未消费只降级为 note（不在真因
上叠次生 fail）；`capacity` 块全部 region 被排除 = 该块未判任何东西，直接 fail。

本验证面与 capacity 的**三句归属**（与消费侧规则第 10 条同口径）：

1. **复算义务归 coding 侧的 audit**——D1–D5 的算术由
   `buckyball_chip_audit`（`core-capacity-fit`）判，且它是 coding 侧 **accept 门禁**的一部分：`result === 'ACCEPT'` 才允许
   交付；**audit 由 coding 会话自跑自贴，CI 从头到尾不执行它**。verifier 不重跑这些判据，也不自行
   重算 `peakBanks` 的算式和。
2. **verifier 只核一致（对的是 PR body，不是「注入块」）**——判定块里没有 audit 内容可消费；verifier
   能看到的是任务 prompt 里那份 pr-context.json 的 `body`（coding 侧把 audit 输出摘要贴在 PR 描述
   里）。义务 = **清单声明了 capacity 块时**，把该声明与 body 里那段 audit 摘要逐条对照：
   一致即照录，不一致（清单写了 capacity 块而摘要里没有 `core-capacity-fit` 的对应结论，或声明的
   region 与 audit 判定对不上）即该主张 FAIL，归因「证据清单与实物不符」。清单没声明
   capacity 块时本轮没有这项义务，也不得凭缺席判 FAIL。
3. **CI 判定块不机判其内容**——五个确定性脚本没有一个解析 `capacity:` 的字段值（清单语法闸门
   只管 `stage:`/`chip:`/`phase:`/`round:`/`probe:`/`perf:`/`ball-expect:` 这 7 类）；把 capacity 写成非法结构不会
   PRE-FAIL，它只会在 verifier 的一致性核对处被抓住。所以「CI 绿 + capacity 主张没被 audit
   支撑」不是放行，第 2 句就是这条缺口的承载点。

**ball-expect 字段规范（清单侧 ball 落点期望）**：`ball-expect: <stem> <MNEMONIC>[,<MNEMONIC>…]`，一个 stem 一行，mnemonic 是 ballISA 的大写标识符（多枚逗号分隔）；stem 必须落在**本轮测试集**（本轮 `probe:` / `perf:` 声明的 stem，加上本轮声明模型在 build.py 的 run stem——bind 轮的 probe 步骤就是这些 stem），不在即 PRE-FAIL；语法不合的行由 validate-manifest.mjs 的语法闸门点名，不静默丢弃；合法声明行原样照录入 `[manifest]` 段，是 playbook「失败语义」零事件分级 FAIL 分支的唯一清单侧依据。

**JUnit 产物落点（实测三形态）**：`buckyball_bbdev_junit_read` 同时探三处并按 mtime 与本轮
对时——`examples/chips/<chip>/configs/generated/bemu/target/nextest/**`（bemu lane）、
`bebop/target/nextest/**` 与 `bebop/target/<chip>/nextest/**`（verilator lane 与 cargo
chip-scoped 形态）。注意上游自身不这么收：check.yaml:181 的 glob 是
`bebop/target/<chip>/nextest/junit-bbdev-*.xml`（chip 段在路径里），而实测落点无 chip 段
（bemu 在 generated 树、verilator 在 `bebop/target/nextest`），故上游该步骤在实测轮次里
实际 `found=false`、junit 报告与 artifact 两步都不发布——本工具按实测三形态探，不照抄
上游 glob。

**覆盖面契约（2026-09-06 判定代码化重述）**：① 模型覆盖（有模型写集时必判）——三态判定
由 CI 脚本 binding-check.mjs 产出并注入（判定事实源与规则见 §2.1）；verifier 消费注入值，
行为契约（与 prompt.ts 口径一致）：模型覆盖：`[binding]` 判「覆盖必做」时把清单声明的
models 传入 plan——build/probe 不过即 FAIL；已绑定模型的写集零执行覆盖不得 PASS。判
「豁免：无模型写集 / 豁免：模型未绑定」时结论照录注入行与判定依据（显式判定，非静默跳过）。
probe 零事件分级（6557660 确立；probe 轮完整程序事实源 = prompt.ts「probe 轮（性能探针）」
一节，判定语义与 prompt.ts 口径一致）：bdb.ndjson 零字节/零 itrace 事件（itrace 仅在
ball-op 触发、mtrace 仅在 mvin/mvout；全标量 host fallback 形态物理上产空流：上游依据
bebop@6e389513 src/nodes/bemu/src/trace/itrace.rs:13 +
src/nodes/bemu/native/ffi.rs:839 的 ball-op 唯一触发点；fork 演练记录 PR #15
实证）时看清单：未声明 ball 落点期望 → 不是失败，空流本身即形态证据，该 stem 记 PASS，
结论注明「零 ball-op：host fallback 形态（probe 仪器不适用）」并附分析器报错原文；声明了
ball 落点期望 → 该 stem FAIL，归因「ball 未执行（layout 管线断点）」。该形态下 analysis 步骤以
exit 1 收场**不另记失败**（上游分析器对 `--itrace` 而零事件按设计抛 `no itrace events in <bdb>`
并以 1 退出：`bemu_analysis.py:188-189,266-271`），这条红属零事件分级的覆盖范围，判据仍是清单的
ball 落点期望；只有非该形态的 analysis 失败才记「probe trace 分析失败」。零事件轮的取证行是
**哨兵行** `probe-evidence: <stem> cycles=none (instrument-not-applicable)`（见 §2.1 末「取证行
形态」条），不产数字行。② complete 层叠加
（与 prompt.ts 口径一致）：生成规则的权威事实源是工具本身（对齐上游
$BB/.github/workflows/check.yaml:123-156 全链顺序 config install→compiler→workload
clean/build→bemu→verilator；complete 层叠加 bemu pk 批；ball/chip 再叠加 verilator 前置四步
clean→verilog→build→batch）。verilator pk 不在生成空间内，属范围裁决：上游 check.yaml:156
非 rushB 只跑 elf-tests、:173 仅 rushB 下跑 pk-tests，toy/pebble enable_rushb=true
（check.yaml:66,71）；verify-runner 两层均不进 rushB 空间，故不生成 verilator pk。上游
verilator 的 workloads-pk.toml 是注册着的（toy 15 条 / pebble 35 条），只是不在本验证面的
执行范围内。batch lane 可用性闸门（与 prompt.ts 口径一致）：bbdev_plan 按
examples/chips/<chip>/regression/batch/<backend>/workloads-<elf|pk>.toml 的实物存在性裁剪
batch 命令（goban/poly 无 regression 目录、multi-rocket 无 pk 清单）；缺失 lane 不出现在
steps 里，改在 `skippedLanes` 注明，结论照录「该 lane 上游无实物，未执行」，不记 FAIL
也不静默。

### 2.3 分层门禁的 CI 形态

- `bb-verify.yml` 的 `workflow_dispatch` 输入 `layer: merge|complete`（默认 merge）；
  `pull_request` 自动触发固定跑 **merge 层**。
- complete 层只经手动 dispatch 发起；结论评论中注明层级。
- 「Deterministic verdict inputs」步骤（§2.1 判定侧）在持久化根 prepare 之后运行，判定块
  注入 task-prompt.md；脚本非零退出 → job 红。
- VERDICT 语义与退出码门禁不变（先回贴后裁决，宁红不假绿）；2026-09-06 起另有两道硬门禁：
  评论在场门禁（PR comments ∪ reviews 查不到首行 `^VERDICT: (PASS|FAIL)` 即判红，与
  playbook「回贴失败即任务失败」构成双保险）、只读门禁（会话前后持久根 tracked diff 快照
  比对，会话侧任何 tracked 改动即红）。

### 2.4 失败归因（ playbook 增补，轻量）

FAIL 报告在现有四要素上加一条归因入口（《探索文档》§3 Phase 6 的互证逻辑）：
bemu 挂 → 语义/集成问题（先修 C/bemu）；bemu 过而 verilator 挂 → RTL 问题；
workload build 挂 → 注册/构建系统问题。只写决策树入口，不做自动根因分析。

## 3. 实现范围（只许动这些）

- `verify-runner/src/prompt.ts`：playbook 重写相关章节（阶段识别、映射表、分层语义、
  归因入口）；VERDICT 首行约定不变。
- `verify-runner/ci/bb-verify.yml`：加 `layer` 输入并传给 task prompt 模板；
  task-prompt 模板若独立成文件则一并改。
- 文档：DELIVERY.md 追加本任务的交付记录；《探索文档》§12 路线图 ④ 标完成。
- **禁止**（本任务书 2026-08-30 当时的边界）：改 bbdev 三件套工具代码（bbdev-*.ts）；动
  chip-designer/ball-designer/workload-integration 的任何文件（证据清单模板更新属各线自行
  跟进）；开放 uvm/yosys/dc 进默认层；改 buckyball 仓库（fork 的 bb-verify.yml 同步除外，见 §4）。
  **后续变更记要**：本条「零改动」界限只对当时的任务轮有效，2026-09-06 起已被批准的判定代码化轮
  取代——失效的完整记要（改了哪些文件、现状口径）唯一记在《分阶段交付》§4 表末段，此处不重复。

## 4. 验证与交付

1. **逻辑自验（便宜）**：构造三类假 PR 上下文（声明/缺清单/声明与 diff 冲突各一），
   用 stub bbdev + headless dry-run 断言选中的命令序列符合轮内集表（唯一规范文本 = 《分阶段交付》
   §2.2，本文 §2.2 是指向它的指针）；断言 layer 输入
   正确传导。
2. **真实 E2E（贵，一次即可）**：fork PR #1 上手动 dispatch merge 层重跑，预期 PASS +
   job 绿 + 评论注明层级。complete 层的真实跑留待首个自然 ball/chip PR。
3. fork 的 `.github/workflows/bb-verify.yml` 与本地 `packages/verify-runner/ci/bb-verify.yml`
   保持同步（提交 fork 属已授权范围；buckyball 上游仓库一律不碰）。
4. 交付报告：改动文件清单、自验输出摘要、E2E run URL、与本文档不符之处。

## 5. 停止规则

- 模型不发 tool_calls、zen 网关报错、runner offline 且无法自愈 → 停并报告。
- 证据清单契约需要 coding 插件侧配合而对方未更新 → 不替它们改，报告依赖项。
- 任何"看起来更合理"的额外重构 → 不做，写进报告的"不符之处"即可。

## 6. VERDICT: INFRA 语义（基础设施结论，非验证裁决）

结论通道此前只有两个合法首行值 `VERDICT: PASS` / `VERDICT: FAIL`（§2.1 消费侧、prompt.ts
「终止」节）。2026-09-06 CI 基建加固轮引入第三个值 `VERDICT: INFRA`，专用于**基础设施失败**：
self-hosted runner 侧的可失败步（持久化根 prepare / 确定性预判 / provision / staging 构建）
崩溃、或 runner 整机 OOM/掉线导致会话与机内回流步都跑不到时，回流路径（`bb-verify.yml` 的
`Report failure to the PR` 机内步 + hosted `report` 伴生作业）贴一条**首行 `VERDICT: INFRA`**
的 PR 评论，附失败步骤名与首条真错误行。

语义与契约：

- **不判 PR 内容**。INFRA 只说明「这一轮 CI 没能完成验证」，既不代表代码通过、也不代表失败。
  消费方（人 / dsh 编排 / 路线图门禁）见 INFRA 的**唯一正确动作是重发 dispatch**
  （同一 PR 再跑一轮 workflow_dispatch，或等 pull_request 重新触发），不得把 INFRA 读作验证结果。
- **与 PASS|FAIL 排它（workflow 侧 4 处）**：行号会随本仓提交漂移，故按**步骤名 + 正则字面**
  锚定（`grep -n 'PASS\|FAIL' packages/verify-runner/ci/bb-verify.yml` 可复现这四条命中）——
  ① `Run verify-runner` 步 verdict-gate 的 `grep -m1 -E '^VERDICT:[[:space:]]*(PASS|FAIL)'`；
  ② 同步内 stdout 查不到时的回退查询（进步 `test("^VERDICT: *(PASS|FAIL)")`）；
  ③ `Gate: verdict present on the PR (no fake green)` 步的 jq 同名 test；
  ④ 两处「本轮窗口内是否已有结论」的站开探测（`Report failure to the PR` 机内步 +
  hosted `report` 作业的 `Detect missing verdict…` 步，jq 同名 test）——
  workflow 侧**全部只认 PASS|FAIL**。故 `VERDICT: INFRA` 首行：① 不被任何门禁当作真结论
  （INFRA 不会让 job 变绿，也不会被「已有结论即跳过」误命中）；② 回流路径的站开探测同样
  只认 PASS|FAIL，所以一条 INFRA 不会被误当成「已出结论」而抑制后续重发的真结论。这条排它性
  是契约的一部分：任何一侧改动这些正则，必须同步确认仍不匹配 INFRA。
- **第 5 处消费者刻意不对称（watchdog）**：`packages/verify-runner/scripts/bb-verify-watchdog.sh` 的
  判据③（run 已 completed 且失败/取消/超时，但时间窗内 PR 无任何结论）的正则**含
  PASS|FAIL|INFRA**——它问的是「这条 run 留没留下任何结论」，INFRA 也算留痕（已贴则不再
  补报）。这与 workflow 侧的排它方向相反，是两种用途而非笔误：**两侧的正则都不得向对方看齐**
  （workflow 侧排除 INFRA 是为了让 hosted `report` 能 PATCH 机内已贴的那一条；watchdog 收录
  INFRA 是为了不重复补报）。改动任一侧前先读这条。
- **幂等与不抢通道（「至多一条」= 无条件，去重键只含 run）**：机内回流步与 hosted `report`
  作业复用同一隐藏 marker `<!-- bb-verify:ci-error run=<id> -->`——**去重键只有 run**，
  attempt 不进了 marker，只写进评论正文做审计（`- Run：<url> (attempt N)` 一行）。所以
  同一条 run 全程**至多一条** INFRA：机内重入、hosted 补报、重跑（attempt+1）一律走 PATCH
  更新同一条评论 = **正文更新而非新贴**。若本轮窗口内已存在真 PASS|FAIL（会话正常贴上，或
  门禁已判），两条回流都**主动跳过**，绝不覆盖真结论。（marker 去重键的旧形态含 attempt
  （`run=<id> attempt=<n>`），彼时「至多一条」只在同一 attempt 内成立、重跑会另起一条；
  2026-09-06 受控红演练（fork PR #27）后才改为只含 run 的现形态，当时规范文本里的旧口径
  随之过期。）
  **两条写路径的分工不对称，但「不降级」那条不是**（这是本节的实质内容，不只是幂等键形状）：
  机内回流步持有 per-step tee 日志，是**权威归因人**——它拿到真错误行时一定覆盖既有条目；
  hosted `report` 只有扁平 job 日志（`##[group]` 头是脚本第一行而不是步名，本 workflow 四个
  可失败步都以 `Run set -euo pipefail` 开头，切不出步片段），只在「机内没贴上」时独立贴。
  而**「绝不把已锚定的真错误行降级成占位串」是两条写路径共用的规则**（`61b5266`）：各自 PATCH
  前都查既有条目带不带占位 marker（`<!-- bb-verify:err-line placeholder -->`，两处产出侧打同一
  marker），本轮只是占位串而既有那条已锚定真错误行时一律站开。hosted 侧的升级条件本来就窄——
  对既有条目**只在「该条目的错误行是占位串」且「本次真从日志里拉到了错误行」两件同时成立时**才
  PATCH，否则原样保留；机内侧此前是无条件 PATCH，同型的隐患出现在重跑那一轮（可能换失败步、
  steplogs 是全新空目录），自 `61b5266` 起一并堵上。hosted 侧的不克制有过实证事故
  （2026-09-06 受控红 round 1，fork PR #27 / run 34053805262）：机内步贴出正确归因的评论
  仅 16 秒就被 hosted 作业 PATCH 覆盖成占位串——同一 run 的评论 created/updated 时间对上
  （19:06:19Z / 19:06:35Z）。规范锚点 =
  `bb-verify.yml` 头注的「『至多一条』是无条件的，去重键 = run_id」条与两处 `MARKER=` 行，
  `scripts/bb-verify-watchdog.sh` 用同一 run-only 口径匹配既有条目（一处口径三处消费）。
  另注：**修复前的历史轮次可能不满足「至多一条」**，检索历史时不得据此判 marker 失效——三类
  已知例外：⓪ attempt 键时代的重跑本就另起一条（该形态已废除，历史条目里仍可见）；
  ① 真结论落在 **review 面**，而旧时间窗判据只取 `.createdAt`（REST 的 reviews 没有
  该键，只有 `.submittedAt`）→ `null >= "<串>"` 恒 false，review 面的结论永远进不了窗口，于是
  站开探测漏判、INFRA 与真 PASS 并存；② **绿 run 的 hosted `report` 补贴**——`if: always()`
  使它在 verify 成功收尾但窗口内查不到结论时仍按 INFRA 报。①② 两处 2026-09-07 起已修：时间窗字段
  统一写 `(.createdAt // .submittedAt)`（workflow 四处 + watchdog 同口径），且探测本身失败
  （取不到 `created_at`、jq 输出非数字）时**站开不贴**（fail-closed：「不知道有没有结论」不等于
  「没有结论」）；评论在场门禁的反向 fail-closed（探测失败即判红）也是同批改动。

## 7. lane 登记表（上游 lane → 本机可用性 → 验证面归属）

上游可跑 lane 的完整清单与其在 `9bb40565` pin 上的锚点、命令、工具/license 依赖、本机有无、
以及归属验证面/层级。命令字面量的唯一事实源仍是上游 workflow（见 §2.0），本表只做**登记与
归属裁决**，不复述为规范。bbdev 的 `uvm` 子命令只有 `build`/`run` 两个路由（`api/steps/uvm`），
无 `verilog`。

| lane             | 上游锚点（pin 9bb40565）                                                                                                                      | bbdev 命令                                                                                                                | 所需工具 / license                                                                         | 本机有无                                                                                                                                                                                                                                                 | 归属层                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| bemu elf         | `check.yaml:128-135`（`run_bemu_elf_tests`；toy `:66`、pebble `:71`）                                                                         | `bbdev bebop-bemu --batch '--chip <c> --test elf-tests --clean-before'`                                                   | bemu(Rust，随 bebop 构建)、spike                                                           | **有**                                                                                                                                                                                                                                                   | merge                                              |
| bemu pk          | `check.yaml:137-144`（`run_bemu_pk_tests`）                                                                                                   | `bbdev bebop-bemu --batch '--chip <c> --test pk-tests --clean-before'`                                                    | 同上 + pk ELF 清单                                                                         | **有**（受 §2.2 batch lane 实物闸门按 chip 裁剪）                                                                                                                                                                                                        | complete                                           |
| verilator        | `check.yaml:146-156`（`run_verilator_batch_tests`；build+batch 四步）                                                                         | `bbdev bebop-verilator --clean/--verilog/--build/--batch`                                                                 | verilator（`result/bin/verilator` 实测在）                                                 | **有**                                                                                                                                                                                                                                                   | complete                                           |
| rushB            | `check.yaml:158-173`（`enable_rushb && *`）                                                                                                   | `bbdev ... --rushB bemu/verilator`                                                                                        | rushB 流程（bemu/verilator rushB 批）                                                      | 有工具，**不进本面**                                                                                                                                                                                                                                     | 范围裁决：merge/complete 均不进 rushB 空间（§2.2） |
| eval-area-power  | `regression.yml:50-119`（`gate`+`eval-area-power` 作业；DC area `:107`、DC power `:119`）                                                     | `bbdev dc --area` / `bbdev dc --power`                                                                                    | **Synopsys DC**（dc_shell）+ SNPS license（`SNPSLMD_LICENSE_FILE 26000@127.0.0.1`，`:75`） | **dc_shell 本机无**（license 端口 26000@127.0.0.1 实测 OPEN，但无 DC 可执行文件）                                                                                                                                                                        | 人工（不进验证面）                                 |
| verification-uvm | `regression.yml:130-181`（`verification` 作业；pebble `run_uvm: true` `:141`，`bbdev uvm --run` `:181`）                                      | `bbdev uvm --run '--chip pebble'`                                                                                         | **VCS + urg** + SNPS license（`:150` 同 26000@127.0.0.1）；上游先 `source ~/.zshrc` 再接线 | **license 端口 26000 可达（实测 OPEN）；VCS/urg 未证实安装**——宿主 PATH 上 `which vcs`/`which urg` 皆无命中，登录 shell 的 zshrc 接线亦未复核到实物（早期记为「本机有 VCS+urg」属过度声称，2026-09-07 下修为本行口径）；另 layernorm 的 `verify/` 树缺失 | 人工（不进验证面）                                 |
| eval-performance | `regression.yml:317-370`（`eval-performance` 作业；pebble × {lenet,mobilenet,resnet,yolo}，`bebop-p2e --runworkload` `:370`）                 | `bbdev workload/kernel --build --model <m>` → `bbdev bebop-p2e --runworkload --chip pebble --bitstream <bit> --model <m>` | **FPGA bitstream**（`bebop/build/<chip>-*/fpgaCompDir/bitstream.bit`）+ HPEC/P2E runtime   | **需 FPGA/HPEC，本机无**（vivado/hpec 实测皆不在）                                                                                                                                                                                                       | 人工（不进验证面）                                 |
| fpga             | `regression.yml:192-315`（`fpga-bitstream` 作业 `:192-257`、`fpga-check` 作业 `:259-315`；`bebop-p2e --verilog/--buildbitstream` `:240-241`） | `bbdev bebop-p2e --verilog/--buildbitstream`、`--batch`                                                                   | FPGA 综合/布局布线工具链                                                                   | 同 eval-performance，**本机无 FPGA**                                                                                                                                                                                                                     | 人工（不进验证面）                                 |

要点：

- **本验证面（bb-verify，merge/complete 两层）实际覆盖的 lane** = bemu elf（merge）、
  bemu pk + verilator（complete）；rushB 属范围裁决不进，其余四条
  （eval-area-power / verification-uvm / eval-performance / fpga）**均人工、不进本面**——
  前三者受 license/专用工具约束，`uvm --run` 虽是上游 pebble 的现役门禁
  （`regression.yml:141,181`），本面有意排除。
- **这些 lane 的载体 workflow（check.yaml / regression.yml）在 fork 上已全部 disabled**
  （见 `packages/verify-runner/ci/runner-setup.md` §4）：它们在 fork 上 `runs-on: check` label
  不存在，只会永挂 queued；禁用后 fork 的唯一验证入口是 bb-verify。**红线：不得为「让
  check/regression 能跑」而给 runner `amax` 加 `check` label**——那会让上游
  `ci_repo_lock.sh` 的 `git clean -ffd` 打到持久化热树、且两把锁互不互斥（规范文本同在
  `packages/verify-runner/ci/runner-setup.md` §4 红线条）。
- `eval-performance` 侧的 model_layout 与 `MODEL_LAYOUT`（workload 构建消费的那份，
  `bbdev/api/steps/workload/01_build_event.step.py`）是两套（§2.1、§11 P1 记要）；本表只登记
  lane 归属，不改变本面只看前者的裁决。

## 8. 单作业（single-job）设计理由（bb-verify.yml 头注同步）

`bb-verify.yml` 只有一个 `verify`（self-hosted）作业 + 一个 `report`（hosted）伴生作业，不是
把验证拆成多作业并行。**原因是三条单资源约束，不是「热树不能被多作业复用」这种笼统说法**：

1. **单 runner slot**：本机只有一台 self-hosted（`amax`，label `cpu-server`），验证本体依赖它的
   热 nix store / 热构建树；多作业会互相争抢同一 slot。
2. **单一可变持久根**：`/home/ROXY/bb-verify/buckyball` 是共享可变状态，`prepare` 步用 flock
   独占切换检出（fetch PR head → detach checkout → 增量 submodule），并发会互相踩检出。
3. **单一结论通道**：一个 PR 一次只应有一个 verdict 作者（会话贴 PASS/FAIL；机内回流步与
   hosted report 只补 INFRA 且共用 marker），多结论作业会破坏「不抢通道」语义。

`report` 作业**不违反**以上约束：它跑在 GitHub 托管 runner 上，不占本机 slot、不碰持久根、
不用 DEEPSEEK_API_KEY，只经 API 读 verify 的 job/step 快照与日志，专补「runner 整机已死、
机内回流步根本执行不到」这一 verify 自身无法自报的场景（实证公共 fork hosted runner 可起，
run 33262256989）。
