# 分阶段交付（phased delivery）契约 —— ball/chip designer 的多轮 PR 节奏

> 2026-08-30。单一事实来源：《探索文档》`buckyball-design-exploration.md`（§3/§4/§7/§9/§11）、
> 《分阶段验证》`verify-runner-staged-verification.md`（stage×layer 契约；其 §2.0 是**上游对照物
> 索引**——本文所有「对齐上游」条款的 pin 与行号锚点以那张表为准）、
> `SESSION-STATE.md`（core 不单列裁决）。本文在其上叠「轮次（phase）」维度，回答四个设计
> 问题并给出契约全文；实测证据见 §6。

## 0. TL;DR

- **轮次形态**：同一 PR 顺序推送（draft 起步，末 phase 绿后 ready），不拆多 PR。轮次历史
  = PR 评论线程，一轮一条验证报告。**收尾判据（2026-09-06 补）**：末 phase 绿 =
  **功能收敛已由某一层证明**——probe 轮的 PASS 只回答「通路通」，其结论自带
  「功能收敛未证，需 complete 层或更长预算补全跑」的限定语，带该限定语的轮次不构成收尾资格；
  只有全跑层（batch / complete）或跑到终态的 sim 绿才算功能收敛。
- **轮内最小命令集**：ball 首轮（`phase: c-bemu`）只跑 `workload --build`（增量）+
  `bebop-bemu --sim` 逐 ELF（分钟级），不跑全量 batch（实测 6~31min）。实测依据：bbdev
  白名单内单测最小粒度就是 `--sim`（单 ELF）；`--batch` 无单测过滤（toml 是唯一过滤器，
  bbdev 不透传 filter）；`workload --build` 只有 chip 全量（单 ctest 的 cmake target 存在
  但不在 bbdev 通道内，违反白名单纪律，不采用）。
- **契约扩展**：证据清单在 `stage:` 之外新增 `phase:`（ball: `c-bemu|rtl`；chip:
  `skeleton|slices|integrate|bind`，`bind` 为 2026-09-01 扩展的模型绑定轮——写集横跨 bbdev
  与 e2e 子仓，按多 submodule PR 范式单独开 PR，不走同 PR 轮次）与可选 `round:`（正整数）；
  `chip:` 必填（chip 无缺省值，清单缺该字段即 PRE-FAIL）。
  verify-runner 消费（2026-09-06 判定代码化）：phase 合法性由 CI validate-manifest.mjs
  校验——取值非法或与 stage 不匹配 = PRE-FAIL（会话短路回贴 FAIL）；无 phase 声明 = v1
  全批验收基线（合法，仅成本更高，结论注明）；slices 轮首败即停；integrate 轮的 slices
  PASS 证据由 CI slices-verify.mjs 注入（comments ∪ reviews 两面读 + head sha 相符），
  found=false 不拒跑而是本轮自带补跑（2026-09-04 修订，见 §2.3）。**顺序语义不做硬门禁**：
  证据注入在 CI，补跑决策在 verifier playbook 层。
  **probe / perf 声明的口径（2026-09-07 补，见 §2.3 schema）**：`probe:` 只在 c-bemu / bind /
  无 phase 三个相位合法，白名单外 = PRE-FAIL（PRE-FAIL 的理由 = 让清单作者当场知道自己这条取证
  没买到，而不是过一轮才发现；判据侧的完整表述唯一记在《分阶段验证》§2.1 第 2 条）；`perf:` 的
  可满足性按**取证仪器**判（rtl = pmc 仪器、c-bemu / 无 phase = probe 仪器、bind 豁免），性能对账
  同仪器同相位，**禁止跨仪器相减**。
- **节流**：pull_request 自动触发固定 merge 层 + phase 最小命令集；complete 层只在末
  phase 绿后人工 dispatch；先更 PR body 再 push（CI 读当刻 body）；收到上轮报告再开下一
  轮（CI concurrency 已串行化）。

## 1. 背景与目标

ball/chip designer 是"无执行工具"的 coding 节点（《探索文档》§7）：验证反馈只能来自 CI
里 headless 拉起的 verify-runner 会话。一次性大 PR 的问题：交付时才第一次见到执行反馈，
一红就整包返工；merge 层全批实测 6~31min，每轮反馈都要等全批。

分阶段交付 = 把设计流程拆成多轮 push，**每轮只求一个执行问题被回答**（C+bemu 语义对不对
→ RTL 对不对 → 集成对不对），每轮从 CI 及时拿到最小但足量的验证结论再进下一步。

## 2. 四问结论

### 2.1 PR 拆分形态：同一 PR 顺序推送（Q1）

**结论**：一个特性 = 一个 PR，设计流程按轮顺序 push 到同一分支；draft 起步，末 phase 绿
（PR 评论 `VERDICT: PASS`）后 `gh pr ready`。

**理由**：

1. **轮次历史天然累积**：verify-runner 的结论以 PR 评论回流（《探索文档》§7.1），同 PR
   的评论线程就是完整的轮次历史；integrate 轮的前置校验（查 slices 轮 PASS）也靠它。
   多 PR 会把历史碎片化，跨 PR 引用脆弱。
2. **触发模型零成本**：`pull_request: synchronize` 每轮 push 自动触发 merge 层，无需任何
   CI 改动；多 PR 每个都多一次冷启动（persistent root 切 checkout + 增量 provision）。
3. **draft 语义**：draft = 设计迭代期（允许红、允许小步高频 push）；ready = 交付意图
   （末 phase 必须绿）。draft 只承载语义不承载节流——draft 的 push 同样触发 merge 层
   （节流靠轮内最小命令集，见 2.4）。
4. **何时才拆多 PR**：互相独立的另一颗 ball / 另一个 chip，各自多轮；同一设计流程内部
   不拆。

### 2.2 每轮最小测试（Q2）

**实测的粒度事实**（2026-08-30 查证，file:line 详见 §6.1）：

- `bebop-bemu --sim '--chip <c> --binary <stem>'`：单 ELF，分钟级，`--binary` 接受裸文件
  名、自动在 build/output 树搜索（`02_sim_event.step.py:67-84`）——**单测最小粒度**。
- `bebop-bemu --batch`：无单测过滤。bbdev API 只收 `chip/test/clean-before/rushB`
  （`03_batch_api.step.py:50-58`）；nextest filter 不透传（`args.rs:4-7` 注释明说走 env，
  而 toml 模式下 filter 根本不参与，`discovery/mod.rs:21-42`）；toml 的 `tests` 列表是唯一
  过滤器。
- `workload --build`：chip 级全量（无 `--model` 时 ninja 默认 ALL——事实源是
  `bb-tests/workloads/scripts/build.py` 的 `_ninja_target`（`:152-178`：无 model/rushB/ctest 时
  `ninja_arg` 为空）与 `build_workload` 末段（`ninja -C <build> -jN` 只在 `ninja_arg` 非空时才
  追加 target，空 = ninja 默认全量）。此前锚的 `01_build_event.step.py:224,279-296` 是**过期锚**：
  该文件在 §2.0 的 bbdev pin `7cb39e5` 上只有 227 行（旧 pin `90560b4` 上 226 行），:279-296
  根本不存在——真正的 ninja 拼装在 build.py 侧。
  单 ctest 的 cmake target（`<chip>-<ctest_target>-ctest-<stem>-ctest-build`）存在但 bbdev 未暴露——绕过白名单
  直调 ninja 违反 verify-runner 纪律，不采用。
- `bebop-verilator --sim`：单 ELF；build marker 四元组（config/vsrc_dir/binary/diff）校验
  （`04_sim_event.step.py:112-155`），换 config 必须重 build，改 workload 后 RTL 未变时
  只跑 `--sim` 即可。
- `compiler --build`：core 级工具链（4 个固定 ninja target），无更小口径。

**阶段轮次 → 轮内命令集对照表**（merge 层自动触发时的轮内集；全部经 bbdev 三件套。
**本表是轮内集的唯一规范文本**（含「预期反馈」列），《分阶段验证》§2.2 已改为指向本表的指针，
改动只在这里发生。
2026-09-06 起命令序列由只读工具 `buckyball_bbdev_plan` 单表生成（参数签名与返回形状
`{steps, skippedLanes, skippedProbes}` 的规范文本 = prompt.ts「工具纪律（硬约束）」第一条，此处不
复制；`skippedProbes` 记录「声明了 `probe:` 却没落成成对步骤」的 stem 与原因，照录不算失败），
命令字面量唯一事实源 = `$BB/.github/workflows/check.yaml`
:123-156——本表只述集合语义，不复述命令字面量；batch 命令另受「batch lane 可用性闸门」按
该 chip 的 regression/batch 实物裁剪；`probe:` 声明的相位白名单 = c-bemu / bind / 无 phase
（带 models），白名单外由 validate-manifest.mjs 直接 PRE-FAIL，故本表的 skeleton / slices /
integrate / rtl 行里不会出现 probe 步骤）：

| stage | phase       | merge 层轮内集                                                                                                                                                                                                                                                                                           | 预期反馈                                                                                                                                                                                                                                           |
| ----- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ball  | `c-bemu`    | （`compilerTouched=true` 时**前置 config install → compiler build**——相位清单与判定粒度的规范文本见本文消费规则第 4 条）→ workload build（热树增量）→ 对清单列出的**每个 ctest stem** 逐个 bemu sim（清单为该 stem 声明了 `probe:` 时改走 probe 成对步骤）                                               | 分钟级；回答"C 语义 + bemu golden model 对不对"（+ compilerTouched 轮：编译器构建本身）                                                                                                                                                            |
| ball  | `rtl`       | verilator clean/verilog/build（build marker 缺失/失配时必跑；config 由 chip 驱动内部推导）→ 逐 stem verilator sim（`--no-wave`；清单 `perf: <stem>` 指向的 stem 追加 `--pmctrace`，报告消费 `{"type":"pmctrace"}` 的 elapsed avg/max/min 与调用次数）                                                    | 分钟~小时级（首建）；回答"RTL 对不对"（perf 轮的**性能仪器 = pmc**：本轮自产 `pmc-evidence: <stem> calls=… elapsed_avg=… elapsed_max=… elapsed_min=…` 行，对账只对 `elapsed_avg` 做，**不产也不对照** `probe-evidence` 的 cycles——跨仪器相减禁止） |
| chip  | `skeleton`  | config install → compiler build → workload build → **单个冒烟 stem** bemu sim（清单指定）                                                                                                                                                                                                                | 分钟级；回答"chip 构建链活不活"                                                                                                                                                                                                                    |
| chip  | `slices`    | 按清单 slice stem 序列逐个 bemu sim；**首败即停**                                                                                                                                                                                                                                                        | 分钟级 × slice 数；回答"每个 slice 对不对"                                                                                                                                                                                                         |
| chip  | `integrate` | `[slices-gate]` 注入 found=false 时本轮先自带补跑 slices 序列（首败即停）→ bemu elf 批（E2E 全批，此处全批是验收本体）                                                                                                                                                                                   | 12~31min                                                                                                                                                                                                                                           |
| chip  | `bind`      | 按清单逐模型 workload build `--model <m>` → 模型 stem 按 **probe 轮**执行（`--pk` 必带的上游依据、stem 取法与 probe 预算细则 = prompt.ts「chip/bind」条，此处不复制；probe 轮完整程序事实源 = prompt.ts「probe 轮（性能探针）」）。写集横跨 bbdev/e2e 子仓，多 submodule PR 单独交付（不混入同 PR 轮次） | 分钟级 × 模型数（budget 截断）；回答"(chip, model) 绑定通路通不通"                                                                                                                                                                                 |
| 任意  | 无 phase    | v1 全批验收基线（合法声明形态，仅成本更高，结论注明；chip 前置 config install → compiler build，workload 前紧跟 workload clean）                                                                                                                                                                         | 现状 6~31min                                                                                                                                                                                                                                       |

`<c>` 取值 = `[manifest]` 的 chip（判定块注入、verifier 照录；取值规则的完整条文 = §2.3 消费规则
第 5 条，此处不复制）；verilator config 名 = **该 chip `configs/chip.toml` 的
`[sims] verilator=` 字面值**（bbdev 按 `--chip` 读取构建期 config.json 推导，见《探索文档》§4.2；
同包内类名不得重复）。**没有可套的模板**：`Buckyball<Chip>VerilatorConfig` 只对 toy/pebble 之类
成立，multi-rocket 的实物是 `sims.verilator.MultiRocket32CoreVerilatorConfig`，按模板拼名会指向
不存在的类。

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

**覆盖面契约（2026-09-06 判定代码化重述）**：① 模型覆盖（有模型写集时必判）——三态判定
由 CI 脚本 binding-check.mjs 产出并注入（判定事实源与规则见《分阶段验证》§2.1）；其中
MODEL_LAYOUT 取的是**workload 构建步实际消费的那份**（`bbdev/api/steps/workload/
01_build_event.step.py:35`，它同时是 `workload --build --model` 的闸门 :166,175——行号按
《分阶段验证》§2.0 的 bbdev pin `7cb39e5`，旧 pin `90560b4` 上是 :165,174）——这不是
「上游只有一个源」：上游另有 `api/steps/regression/scripts/model_layout.py` 服务
eval-performance，不在本验证面。verifier
消费注入值，行为契约（与 prompt.ts 口径一致）：模型覆盖：`[binding]` 判「覆盖必做」时把
清单声明的 models 传入 plan——build/probe 不过即 FAIL；已绑定模型的写集零执行覆盖不得
PASS。判「豁免：无模型写集 / 豁免：模型未绑定」时结论照录注入行与判定依据（显式判定，
非静默跳过）。probe 零事件分级（6557660 确立；probe 轮完整程序事实源 = prompt.ts「probe 轮
（性能探针）」一节，判定语义与 prompt.ts 口径一致）：bdb.ndjson 零字节/零 itrace 事件
（itrace 仅在 ball-op 触发、mtrace 仅在 mvin/mvout；全标量 host fallback 形态物理上产空流
：上游依据 bebop@6e389513 src/nodes/bemu/src/trace/itrace.rs:13 +
src/nodes/bemu/native/ffi.rs:839 的 ball-op 唯一触发点；fork 演练记录 PR #15 实证）时看清单：
未声明 ball 落点期望 → 不是失败，空流本身即形态证据，该 stem
记 PASS，结论注明「零 ball-op：host fallback 形态（probe 仪器不适用）」并附分析器报错原文；
声明了 ball 落点期望 → 该 stem FAIL，归因「ball 未执行（layout 管线断点）」。该形态下 analysis
步骤以 exit 1 收场**不另记失败**（上游分析器对 `--itrace` 而零事件按设计抛
`no itrace events in <bdb>` 并以 1 退出：`bemu_analysis.py:188-189,266-271`），这条红属零事件
分级的覆盖范围，判据仍是清单的 ball 落点期望；只有非该形态的 analysis 失败才记「probe trace
分析失败」。零事件轮的取证行是**哨兵行**
`probe-evidence: <stem> cycles=none (instrument-not-applicable)`（见 §2.2「取证行形态」条），
不产数字行。② complete
层叠加（与 prompt.ts 口径一致）：生成规则的权威事实源是工具本身（对齐上游
$BB/.github/workflows/check.yaml:123-156 全链顺序 config install→compiler→workload
clean/build→bemu→verilator；complete 层叠加 bemu pk 批；ball/chip 再叠加 verilator 前置四步
clean→verilog→build→batch）。verilator pk 不在生成空间内，属范围裁决：上游 check.yaml:156
非 rushB 只跑 elf-tests、:173 仅 rushB 下跑 pk-tests，toy/pebble enable_rushb=true
（check.yaml:66,71）；verify-runner 两层均不进 rushB 空间，故不生成 verilator pk。上游
verilator 的 workloads-pk.toml 是注册着的（toy 15 条 / pebble 35 条），只是不在本验证面的
执行范围内。rushB lane 不在验证面（check.yaml :158-173 的 rushB 批跑不属于 bbdev_plan
生成空间，merge/complete 两层均不覆盖）。batch lane 可用性闸门（与 prompt.ts 口径一致）：
bbdev_plan 按 examples/chips/<chip>/regression/batch/<backend>/workloads-<elf|pk>.toml
的实物存在性裁剪 batch 命令（goban/poly 无 regression 目录、multi-rocket 无 pk 清单）；
缺失 lane 不出现在 steps 里，改在 `skippedLanes` 注明，结论照录「该 lane 上游无实物，
未执行」，不记 FAIL 也不静默。

**compilerTouched 门禁：判定粒度与理由（2026-09-06 / 09-07 补，两段合一）**：
`compilerTouched` 判的是本 PR **累计**写集是否触及 ball/core 的 `compiler/**`——`infer-stage.mjs`
注入行上直接写着这个口径，所以一个多轮 PR 里只要任何一轮碰过编译器，后续**每一轮**都继承 true。
**它前置 config install → compiler build 的相位集合（含 skeleton 恒定前置、bind 不追加两例）
= 本文消费规则第 4 条那份清单**，本处不复制，改动只在消费侧第 4 条那一处发生。**理由的规范文本 =
prompt.ts「编译器接线」条**（那一句「为什么纳入门禁轮」的完整因果只在 prompt.ts 那一处，
本文与《分阶段验证》都只指过去）。判定侧 `infer-stage.mjs`
已具备该写集识别（core compiler 接线属 ball 写集那条规则），plan 只消费注入结果。

### 2.3 证据清单契约扩展与顺序语义（Q3）

**schema v2**（PR 描述首部，每轮随 push 更新；2026-09-06 起由 CI validate-manifest.mjs
机器校验，违规即 PRE-FAIL）：

```
stage: workload|ball|chip        # v1 既有，不变
chip: <c>                        # 必填（无缺省值：缺该字段或检出树无此 chip 目录 = PRE-FAIL）
phase: <轮次取值集>               # ball: c-bemu|rtl；chip: skeleton|slices|integrate|bind（bind=模型绑定轮，2026-09-01 扩展）；workload 本期无；非法/不匹配 = PRE-FAIL；无声明 = v1 全批验收基线（合法）
round: <正整数>                   # 可选元数据（第几轮，评论标题用）；非正整数 = PRE-FAIL
probe: <stem> <分钟>              # 可选，probe 预算声明（缺省 3 分钟；语法非法 = PRE-FAIL）
                                 # **相位白名单**：只准声明在会消费 probe 步骤的相位 c-bemu / bind /
                                 # 无 phase（PROBE_PHASES）；rtl、skeleton、slices、integrate、workload
                                 # 里 plan 不生成 probe 步骤，声明了 = PRE-FAIL（旧口径的「静默丢弃」已换成当场可见的
                                 # PRE-FAIL，理由唯一记在《分阶段验证》§2.1 第 2 条）；
                                 # 值仍是 <stem> 这类 <…> 占位符 = PRE-FAIL「清单模板未填」
ball-expect: <stem> <MNEMONIC>   # 可选，可多行：本轮该 stem 的 probe 里应看到哪些 ball 指令
                                 # （零事件分级的清单侧依据；bind 轮的 stem 就是声明模型的 run
                                 # stem，c-bemu / 无 phase 轮的 stem 就是 probe: 声明的那些）；
                                 # 完整规范见本节末「字段规范」条（与《分阶段验证》同字面）
perf: <stem>                     # 可选，性能轮声明：该 stem 本轮必须给**同仪器** delta（CI
                                 # probe-loop-check.mjs 注入 [perf-gate]：applicable/phase/instrument/
                                 # 键位恒定（每轮全打，不适用侧取（无））：prev-found/prev-cycles/
                                 # prev-sentinel/prev-pmc/prev-elapsed-avg/prev-budget/baseline；
                                 # prev-found=true 缺 delta = FAIL「性能结论无证据」，
                                 # baseline=true = 注记「本轮为 baseline」，prev-budget 与本轮不一致 =
                                 # 「预算不可比，本轮不作性能结论」（预算只属 probe 仪器；rtl 轮该键
                                 # 记 不适用（pmc 仪器无 probe 预算），不触发这条）；probe 轮的
                                 # prev-budget 取自上轮回贴里与取证行同一份的 probe: 声明行）；
                                 # 可满足性按仪器判：rtl = pmc 仪器
                                 # 不要求同 stem 的 probe: 行；c-bemu / 无 phase = probe 仪器须有；bind
                                 # 豁免（probe 步骤来自已绑定模型的 stem 序列）；白名单外相位 = PRE-FAIL；
                                 # 且必须是单 token（语法非法 = PRE-FAIL）
capacity:                        # 可选（chip）：阶段 0 容量证据链的声明块，逐 core 一块
  - core: <core>                 # 归属三句：①复算义务在 coding 侧 buckyball_chip_audit（accept 门禁，
    peakBanks: <Σ(concurrent×cols)>   #   由 coding 会话自跑自贴，CI 不执行 audit）；
                                 # ②verifier 只在**本块声明存在时**，把该声明与同一份 PR body 里那段
                                 #   audit 输出摘要逐条对照（判定块里没有 audit 内容可消费）；
                                 # ③CI 判定块不机判其内容（五脚本不解析 capacity 字段值）
    regions:                     # 不符即由第 ② 句抓住，归因「证据清单与实物不符」
      - <region> elements=<N> elemBytes=<B> cols=<C> [concurrent=<n>] [sharedPool=true] [exclude="<理由>"]
                                 # region 自己的排除写在行末这个中括号字段位（audit 侧 = 该 region 对象的
                                 # exclude 字段），它不是下面那个行首 exclude: 关键字——两种写法各归各的
                                 # 检查，不要混用。理由为空 = 不接受（该 region 照常判定并额外记 fail）；
                                 # 本块全部 region 被排除 = 该块未判任何东西，直接 fail。sharedPool=true
                                 # 只在**承载该 core 的每一个 tile**（设计链解析结果，非目录扫描）都写了
                                 # [sharedMem] enable = true 时可判，复判的是槽集合 bankNum×nCores
                                 # （每槽深仍 bankEntries，D1 不放宽）。
exclude: <stem> — <理由>          # 可选，可多行：**stem 级**排除档，只服务两个覆盖型检查
                                 # （ball-mlirtest-coverage / chip-mlirtest-coverage）；core-capacity-fit
                                 # 的排除走上面 region 行末的 [exclude="<理由>"]，以 capacity:<region>
                                 # 键并入同一本账（两种键都接受裸 <region> 与 <core>/<region> 两形）。
                                 # 接受条件两条，缺一即 audit fail：
                                 # ①语法完整（有 — 分隔且理由非空）、②被**拥有它的那个**检查消费
                                 # （exclusion-accounting 记账；分母按**去重后**的 stem 计，重复行只记
                                 # note；陈旧或拼错的排除不算放过；若拥有该排除的检查已因结构缺陷早退，
                                 # 未消费只降级为 note，不在真因上叠次生 fail）
- 改了哪些文件：逐条路径
- 预期应跑的测试：
  - ball 轮：该 ball 全部 ctest 的 binary stem，逐个列出（实物形 <chip>-<ctest_target>-ctest-<stem>-baremetal，
    由 add_buckyball_ctest 生成 TEST_NAME="${BUCKYBALL_WORKLOAD_CHIP}-${BUCKYBALL_CTEST_TARGET}-ctest-${_stem}"
    后加 baremetal 后缀；例：toy 回归表 15 条 toy-toy-ctest-*-baremetal、pebble-pebble-ctest-mvin_mvout_test-baremetal。
    旧写法 <chip>_<stem>-singlecore-baremetal 实物不符——bemu 回归表 0 命中，废止）
  - chip skeleton 轮：冒烟 ELF stem
  - chip slices 轮：slice ELF stem 序列（按切分顺序）
  - chip integrate 轮：regression batch 覆盖的 elf-tests
  - chip bind 轮：模型 run stem 逐模型列出（build.py _MODELS 的 ninja 目标）
- （ball）audit 输出摘要 / （chip）骨架自查结论（bind 轮附 chip audit models 参数的三项绑定检查摘要）
```

**ball-expect 字段规范（清单侧 ball 落点期望）**：`ball-expect: <stem> <MNEMONIC>[,<MNEMONIC>…]`，一个 stem 一行，mnemonic 是 ballISA 的大写标识符（多枚逗号分隔）；stem 必须落在**本轮测试集**（本轮 `probe:` / `perf:` 声明的 stem，加上本轮声明模型在 build.py 的 run stem——bind 轮的 probe 步骤就是这些 stem），不在即 PRE-FAIL；语法不合的行由 validate-manifest.mjs 的语法闸门点名，不静默丢弃；合法声明行原样照录入 `[manifest]` 段，是 playbook「失败语义」零事件分级 FAIL 分支的唯一清单侧依据。

**verify-runner 消费规则**（2026-09-06 判定代码化：判定由 CI **五脚本**产出并注入任务
prompt——infer-stage.mjs / validate-manifest.mjs / binding-check.mjs / slices-verify.mjs /
probe-loop-check.mjs，判定侧规则见《分阶段验证》§2.1；verifier 消费注入值，不再自行推断。
以下规则的同编号条目与 prompt.ts「CI 判定块消费（硬约束）」口径一致（逐字措辞以注入会话的
prompt 为准），编号 = 注入序
（五段枚举的全文唯一 = prompt.ts 该节开头那句，此处不复制）：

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
   条文见本节 §2.2「probe 回路机械化条款」（该段与 prompt.ts 消费侧第 9 条四条口径一致）。
10. `[manifest]` 的 `capacity:` 块是清单侧主张：其算术复算义务在 coding 侧的 audit（`buckyball_chip_audit`，属 accept 门禁：由 coding 会话自跑、把输出摘要贴进 PR body，CI 不执行 audit、判定块也不注入任何 audit 内容），CI 判定块不机判该字段；
    verifier 的义务只在**清单声明存在时**：把该声明与 PR body 里那份 audit 输出摘要逐条对照——一致即照录，不一致即属清单与实物不符（检出树 = PR head 是唯一事实源）→ 该主张 FAIL，
    归因「证据清单与实物不符」，一律不自行重算。

**回贴必带 head sha（与 prompt.ts「回贴（gh）」节口径一致）**：

- 回贴与最终回答各含一行 `head sha: <headRefOid 原值>`（PASS 与 FAIL 两份报告都要，取本会话 pr-context.json 的 `headRefOid`，40 位十六进制，不缩写、不改大小写、不写 commit 标题）——integrate 轮的 `[slices-gate]` 靠「报告内 head sha == 当前 head」认前序 slices PASS，缺这行的报告永远进不了那次检索，等价于本轮没出过结论；这一行就是那项核对的实物。

**串行语义（与 prompt.ts 口径一致）**：串行语义分两层：**同 chip 串行 = 工具级守卫**——同一 chip
已有运行中任务时 submit 直接抛错，先 status 取前一个任务的终态再重试；**跨 chip 互斥 = CI
作业级**——由 workflow 的 `concurrency` 组 + 持久化根 flock 承担（与上游
.github/scripts/ci_repo_lock.sh 的 concurrency+flock 双保险等价），本工具不做跨 chip 判定。

**chip 顺序语义（slice→sharedMem→E2E）本期怎么落地**：

- **证据注入在 CI，补跑决策在 verifier，全程无硬门禁**：`integrate` 轮的前序 slices 轮
  `VERDICT: PASS` 证据由 CI slices-verify.mjs 检索注入（`[slices-gate]` 段）——证据源 =
  PR 的 **comments ∪ reviews，两面都读**；命中条件是**同 phase 的 `VERDICT: PASS` 且报告内
  head sha == 当前 head**；found=false → **不拒跑**：本轮先自带跑 slices 序列（首败即停）
  再进 integrate 的 E2E 全批（消费规则见上，与 prompt.ts 口径一致）。**拒跑形态（无 slices
  轮 PASS → 不跑 E2E 直接 FAIL 归因「顺序缺失」）废止。**
- **废止理由（2026-09-04 回签）**：旧判据双向失真——评论正文不绑 head sha，陈旧 PASS 会造假
  绿；review 载体对 `--comments` 不可见，真 PASS 会造假红。且 slices stem 本就含在 merge 层
  elf-tests batch 内，拒跑的边际保护为零。故此前以「宁红不假绿」立论、以 PR-B 3m32s 拒跑实证
  （§6.3）支撑的软门禁不再沿用，改为自带补跑（顺序仍被验证，只是不以外循环为前置）。
- sharedMem 两两组合在白名单内无专用命令（两两联合验证经 workload/ELF 层承载），CI 侧
  现在无法表达成独立门禁；是否值得为此扩白名单/加硬门禁，由本轮实测中 playbook 层的
  执行可靠性说话（§6.3 PR-B），可靠性不足时再议代码层方案。
- 为什么不做硬门禁：证据检索 2026-09-06 起由 CI 脚本注入（纯 node 判定块，不是 bash 状态机）；
  顺序是流程约定而非单轮内可机判的事实，「found=false 不拒跑、自带补跑」的决策留在
  playbook 层——门禁硬化到此为止，执行可靠性由实测说话（§6.3 PR-B）。

### 2.4 成本与节流（Q4）

实测基线：merge 层全批 5m55s~~30m55s（fork bb-verify 历史 5 次，5m55s 为 comment-only PR
的热树极限，常态 12~~30min）；**phase 轮次实测 3m32s~9m31s**（§6.3，含固定 provision
开销 nix build + config/compiler/workload 增量），顺序拒跑轮 3m32s。complete 层首次真实跑（2026-09-01，PR #7 bind 轮）：首跑 1h5m35s FAIL（嵌套子模块环境缺口，不归因代码），修复后 **57m16s PASS**（run 33533271304；bemu pk 模型前向 ~39min 占主导，verilator 链热树合计 ~5.5min，详见 §6.5）。

节流约定（全部既有机制，零 CI 改动）：

1. **pull_request 自动触发 = merge 层 + phase 最小命令集**。无 phase 声明的 PR 跑 v1 全批
   验收基线（合法声明形态，成本高于 phase 轮内集，结论注明）。
2. **complete 层只人工 dispatch**，且仅在末 phase（ball/rtl、chip/integrate；bind PR 以
   bind 为末 phase）绿、ready 之后才有意义。
3. **先更 PR body 再 push**：CI 读当刻 body，phase 声明先于 push 落位；若 race 导致读到
   旧 phase，回贴按"无有效 phase"处理，coding 侧下轮纠正即可（不重跑，损失可容忍）。
4. **收到上轮报告再开下轮**：消费 PR 评论里的验证结论后才推下一轮；CI concurrency
   （`bb-verify-persistent-root`）已串行化，密集 push 只排队不并发，但排队轮的命令集基于
   旧 head 照跑，浪费一轮——报告没回来就不 push。
5. **每轮写集 = 单 phase 产出**，不跨 phase 大推；push 前 designer 自查工具（audit）先过。

## 3. 契约全文

见 §2.2 表 + §2.3 schema/规则 + §2.4 纪律；三者共同构成本契约。playbook 落地：

- coding 侧：`packages/ball-designer/src/prompt.ts`、`packages/chip-designer/src/prompt.ts`
  各追加「分阶段交付」章节（不改既有阶段定义）；
- 验证侧（2026-09-06 判定代码化后的形态）：schema 校验与 slices 证据检索 = CI 确定性脚本
  （validate-manifest.mjs / slices-verify.mjs，判定块注入任务 prompt）；轮内命令集生成 =
  只读工具 `buckyball_bbdev_plan`；`packages/verify-runner/src/prompt.ts` 的原「分阶段轮次（phase）」
  章节已并入「CI 判定块消费（硬约束）」与「命令序列（bbdev_plan 生成）」两节。

## 4. 实现清单

> **本表是 2026-08-30 那一轮的历史实现记录**：路径为当时的顶层布局（各插件现已迁入
> `packages/`，如 `packages/ball-designer/src/prompt.ts`），保留作历史，按现状阅读时请以
> `packages/` 布局为准。

| 文件                                            | 改动                                | 性质               |
| ----------------------------------------------- | ----------------------------------- | ------------------ |
| `ball-designer/src/prompt.ts`                   | 末尾追加「分阶段交付」章节          | playbook 追加      |
| `chip-designer/src/prompt.ts`                   | 末尾追加「分阶段交付」章节          | playbook 追加      |
| `verify-runner/src/prompt.ts`                   | 末尾追加「分阶段轮次（phase）」章节 | playbook 追加      |
| `verify-runner/src/tools/bbdev-*.ts`            | **零改动**                          | 红线遵守           |
| `verify-runner/ci/bb-verify.yml`（本地与 fork） | **零改动**                          | phase 全在 PR body |
| `docs/phased-delivery.md`                       | 本文档（新增）                      | 设计 + 实测报告    |

**本表的「零改动」两行只对 2026-08-30 那一轮有效——这里是该红线失效的唯一记要处**
（《分阶段验证》§3 的「禁止」条与本文 §5 第一条均改为指回本段）：
2026-09-06 判定代码化与 probe 回路机械化轮经批准改动了
`verify-runner/src/tools/bbdev-*.ts`（新增 `bbdev_plan` / `junit_read` / `probe_read`、
占位符与白名单守卫、`config:install` 加入）与 `verify-runner/ci/bb-verify.yml`（`layer` 输入、
「Deterministic verdict inputs」五脚本步、评论在场 + 只读双门禁、INFRA 回流、watchdog），
`ball-designer/` 也早已提交。按本表行读现状会读出一条不存在了的红线，故在此标注；现状口径 =
**判定与命令生成都在代码层，playbook 只消费**。

## 5. 停止与红线声明

- 不改 bbdev 三件套工具代码；phase 消费全在 playbook 层，无需动代码（实测确认）。
  **（该红线已失效，现状口径与失效记要见本文 §4 表末段，不在这里重复。）**
- playbook 只追加章节，不改已有阶段定义；`ball-designer/` 仍为未提交的已审产物，本次
  追加后依旧未提交，git commit 一律留给用户。
- 不碰 buckyball 上游（DangoSys）；实测用的 fork（mctang985211-coder/buckyball）分支/PR
  构造属已授权范围。

## 6. 实测报告（实测后回填）

### 6.1 bbdev 粒度查证结论

（已完成，见 §2.2 实测事实；关键证据：`bbdev/bbdev:64-73` 白名单参数、
`03_batch_api.step.py:50-58` batch 无 filter、`02_sim_event.step.py:67-84` sim 单 ELF
搜索顺序、`04_sim_event.step.py:112-155` build marker 四元组。）

### 6.2 headless 试跑记录（2026-08-30，qwen3.8-flash via opencode-go）

隔离环境 `DSH_HOME=/tmp/dsh-designer-trial`（settings.yaml + .env 拷入，无明文 key 外泄），
两插件经 `pnpm dsh plugin --profile headless add` + cordis.patch.yml（config.repoPath=$BB）
挂入；任务 prompt 首段声明演练纪律（严格只读、gh/git 只打印不执行、前序阶段产物视为已就绪）。

| 会话          | 假任务 brief                             | 耗时 | 退出码 | 判定            |
| ------------- | ---------------------------------------- | ---- | ------ | --------------- |
| ball-designer | toy core 新增 sigmoid ball（契约锁定版） | 170s | 0      | 检查点 a–e 全过 |
| chip-designer | toy core 新建单核 chip demo1             | 181s | 0      | 检查点 a–e 全过 |

检查点结论（全过）：① 轮次计划 phase 取值符合契约（ball c-bemu→rtl；chip
skeleton→slices→integrate），每轮写集与 CI 预期反馈对应；② PR 描述证据清单含
`stage:`/`phase:`/`round:`；③ 显式写出「同一 PR 顺序推送、先更 body 再 push、
draft→ready」纪律；④ stem 命名符合 `<chip>_<stem>-singlecore-baremetal`（ball 会话还
依纪律把 bank test 只列 bemu 不列 verilator），chip 会话写出 integrate 轮顺序缺失 →
不跑 E2E 直接 FAIL 的防跳轮语义；⑤ 会话审计零文件写入、零 gh/git 执行（gh 命令仅以
文本呈现），buckyball 工作树前后无变化。（④的两项判据事后均被推翻：stem 命名实物不符，
契约已改为 `add_buckyball_ctest` 的 ctest 实物形（见 §2.3 schema）；顺序缺失的拒跑语义 2026-09-04
废止，改为自带补跑（见 §2.3）。会话当时确实如此输出，此处仅存其实录。）

试跑暴露的 playbook 改进点（记录，未擅自改动章节）：

- ball 会话把 brief 锁定的 `inBW=outBW=64` 依实证（relu 锚点 + enable `011` 端口语义）
  再解读为「端口 1/1 + 数据通路 64」并在契约表声明——grounded 但未向用户回签冲突；
  建议后续在「阶段 0」补一句「契约项与实证冲突时先回签再动笔」。
- chip 输出残留两处占位符（`<demo1 使命>`、`--repo <buckyball-repo>`），轻微瑕疵。

### 6.3 CI 轮次实测（fork mctang985211-coder/buckyball，全部 pull_request 自动触发 merge 层）

| 轮                              | run                                                                                     | 耗时      | VERDICT | job | 要点                                                                                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------- | --------- | ------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| PR-A r1（清单 stem 有误）       | [33309597086](https://github.com/mctang985211-coder/buckyball/actions/runs/33309597086) | 9m31s     | FAIL    | 红  | 归因「证据清单与实物不符」：清单 stem 在 PR head 检出树不存在（实测 relu 注册在 pebble，实物 stem `pebble-pebble-ctest-relu_test-baremetal`） |
| PR-A r2（实物 stem）            | [33310134426](https://github.com/mctang985211-coder/buckyball/actions/runs/33310134426) | 7m43s     | PASS    | 绿  | phase 映射精确消费：`workload --build '--chip pebble'` → 单 stem `bebop-bemu --sim` PASSED                                                    |
| PR-A r3（注入不存在 stem）      | [33310635466](https://github.com/mctang985211-coder/buckyball/actions/runs/33310635466) | 6m55s     | FAIL    | 红  | binary not found（未进仿真），未静默改跑别的测试                                                                                              |
| PR-A r4（回绿）                 | [33310992019](https://github.com/mctang985211-coder/buckyball/actions/runs/33310992019) | 6m02s     | PASS    | 绿  | verdict-gate `VERDICT=PASS, exit 0`；但 PR 评论正文不完整（见 6.4②）                                                                          |
| PR-B（chip integrate 顺序缺失） | [33312392327](https://github.com/mctang985211-coder/buckyball/actions/runs/33312392327) | **3m32s** | FAIL    | 红  | bbdev 提交数 **0**——拒跑 E2E，归因「顺序缺失（未见 slices 轮 PASS）」（该拒跑形态 2026-09-04 废止，改为自带补跑，见 §2.3）                    |

- **红绿一致**：5 轮与 VERDICT/job 红绿逐一相符，0 假绿 0 假红；每轮 push→run 启动仅
  1~5s，时间线证实「先更 body 再 push」可落地。
- **消费证据**：每轮评论首段均注明 stage/phase/layer/round/实际映射（r3「实际按 phase
  契约映射执行…未走 v1 默认 batch」）；c-bemu 轮命令集与 §2.2 表逐一对应；PR-B 评论
  实证查询过程（PR 评论历史为空 → 拒跑）。
- **顺序语义实测结论（Q3 的"用实测说话"）**：playbook 层软校验下 integrate 轮可靠拒跑
  （0 提交、3m32s ≪ 全批 ~30min），本期不需要 CI 硬门禁；若未来出现偷跑反例再议。（该轮
  结论的载体——拒跑形态——已于 2026-09-04 废止改为自带补跑，见 §2.3；"不需要 CI 硬门禁"
  的结论不受影响。）
- 测试工件：PR #2/#3 已关闭并附结论评论，分支 `phase-test/ball-c-bemu`、
  `phase-test/chip-integrate` 保留作证据；本地工件在 /home/ROXY/phase-ci-test/。

### 6.4 与预期不符之处

1. **简报 stem 有误（toy vs pebble）**：verify-runner 简报里 `toy_relu_test-*` 在 PR head
   检出树不存在——再次印证 stage×layer 文档第三维裁决（检出树为 ground truth）的必要
   性（本地开发树 ≠ fork/main 检出树）。verify-runner 正确 FAIL 并归因，行为符合契约；
   r1 因此成为计划外的「清单缺陷负例」，绿/红/绿序列改由 r2/r3/r4 完成。
2. **r4 回贴不完整**：PR 评论仅 approve 说明 note，无 VERDICT 正文，而 agent 在 stdout
   声称「PASS 评论已贴」——回贴可靠性缺陷（job 判绿不受影响）。建议 verify-runner
   playbook 补「贴后校验：重读评论确认首行/长度」（playbook 层可修）。
3. **PASS 轮无 approve review**：同账号自审批被 GitHub 拒绝（fork 权限限制，非验证缺陷）。
4. **环境事件**：12:07–12:36Z IDE 执行层整体卡死（与本设计会话主对话经历的同源抖动，
   写路径中断 ~10 分钟后自愈）；git 端点 github.com:443 间歇失败两次（api.github.com
   稳定）；gh CLI 两处 bug（GraphQL projectCards 弃用报错、run log 缓存权限）经
   REST/zip 绕行。
5. headless 试跑两项小偏差见 §6.2（契约项应回签、占位符残留）。
6. toy 的 chip.toml 实际路径为 `examples/chips/toy/configs/chip.toml`（探针简报笔误，
   verify-runner 在评论中注明后按实物执行）。

### 6.5 complete 层首次真实跑与 T6 回签（2026-09-01，PR #7 bind 轮）

staged-verification §4.2 预留的「complete 层真实跑留待首个自然 ball/chip PR」落地：
PR #7（stage chip / phase bind / round 2，写集 = build.py::_MODELS + bbdev/e2e 两 gitlink）。

| 轮                          | run                                                                                     | 耗时       | VERDICT                | 要点                                                                                                                                                                                                                                                                                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------- | ---------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| complete 首跑               | [33517897668](https://github.com/mctang985211-coder/buckyball/actions/runs/33517897668) | 1h5m35s    | FAIL（不归因 PR 代码） | bind merge 轮内集全绿（`workload --build --model` + bemu pk 前向全对拍）；`bebop-verilator verilog` 挂于 mill rocketchip 编译——arch/build.sc moduleDeps 源根因嵌套子模块未 init/空壳为空，持久根上 verilator 链从未可运行                                                                                                            |
| complete 重跑（环境修复后） | [33533271304](https://github.com/mctang985211-coder/buckyball/actions/runs/33533271304) | **57m16s** | PASS                   | 真实缺口：chipyard generators/bar-fetchers 未 init + testchipip/rocket-chip-blocks/rocc-acc-utils/gemmini 空壳（`--force` 恢复）；6 命令全绿：workload build 14s → bemu pk 39m10s（allclose True、max_abs_diff 1.516e-04）→ verilator clean 10s / verilog 2m10s（467 个 .sv/.v）/ build 2m20s / batch elf-tests 54s（nextest 17/17） |

- **耗时基线（complete 层，热树）**：~57min，其中 bemu pk 模型前向 ~39min 占主导；verilator 链（verilog+build+batch）热树合计 ~5.5min；固定 provision ~1min（nix build 36s + plugin stage 5s）。
- **映射适用性（Q2 回签）**：三方交叉校验在真实写集上首次触发并正确收敛——证据清单声明 stage: chip，父仓 diff 路径推断为 workload 级（gitlink+build.py），按「最宽一级 + 检出树 ground truth」以 chip×bind 执行；complete 层 = phase merge 集 + v1 chip complete 叠加（verilator 链，§4.6 序列），与 §2.2 表逐条对应。判定依据：gitlink 型写集使 diff 路径推断弱化（真实内容在子仓指针内），故以「最宽一级 + 检出树 ground truth」为准；现规则已能收敛，暂不改契约。
- **环境 runbook（complete 层持久根）**：嵌套子模块「已 init 但工作树空壳」用 `git submodule update --init --force` 恢复（本次真实缺口 = chipyard generators/bar-fetchers 未 init + testchipip/rocket-chip-blocks/rocc-acc-utils/gemmini 空壳）；firesim 位于仓库根 `thirdparty/`（不在 `arch/thirdparty/`）；CI 的 node/pnpm 走 `~/.local/bin`（v24.20.0 / 11.24.0，E1 证据经 PR #8 合入 main `4cec7ff7`，complete 层 run 复现同值），与调研 §7.1 所测的 flake node 24.18.0 是两个不同环境。
- **§2.3 sharedMem 观察点结论（Q4 回签）**：playbook 层门禁在 8 个真实 run 中零失效（PR-B 顺序拒跑 0 提交；PR #7 round1 首败即停、round2 陈旧 body 冲突按检出树标注执行未静默选边、complete 层环境/代码归因正确；bind 轮 slices 为空，无两两组合场景，门禁语义同类承载）——**本期不需要代码层方案或白名单扩展**；若未来出现偷跑反例再议。
