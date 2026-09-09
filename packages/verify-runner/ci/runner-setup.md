# runner-setup：把本机注册为 bb-verify 的 GitHub self-hosted runner（人工操作手册）

> ⚠ 定位声明：本手册与 `bb-verify.yml`、`bootstrap-persistent-root.sh`
> 同属 **fork/本机部署物料，不是上游交付物**。上游 DangoSys/buckyball 的 CI 对照物只有
> `.github/workflows/check.yaml` 与 `.github/workflows/regression.yml`（文件名是稳定锚点，
> 行号与 pin 一律现查，不写死在文档里）；
> 本文件里的账号、label、路径、secret 名与权限实测结论都是这台机器/这个 fork 的部署细节。

日期：2026-08-29。配套工作流：本目录 `bb-verify.yml`（闸门 ③ 提交用）；本文件只供
人工执行，agent 不做任何 GitHub 写操作。

## 0. 前提与本机事实（2026-08-29 预检，证据在 /tmp/phase2-ci/evidence/）

- runner 就是**这台机器**（linux x64，已有 nix 与完整 buckyball 工具链：
  `nix develop -c bbdev --help` EXIT=0，总耗时 3.7s，nix store 已热）。
- `gh` 2.45.0 已装，当前登录账号 `mctang985211-coder`（scopes: gist, read:org,
  repo, workflow）。
- `gh repo view DangoSys/buckyball --json viewerPermission,name` →
  **viewerPermission: READ**（且 visibility: PUBLIC）。即：**当前账号没有 admin，
  方案 A 的网页操作必须由有 org/repo admin 的账号完成**（或先给该账号提权）。
  本地分支 `feat/chip-designer-plugin` 领先 origin 2 个提交 —— 远程 clone 拿不到
  当前工作区状态，这正是工作流改用本机路径 staging 的原因。
- bbdev 不在宿主 PATH（插件按三级解析回退 `nix develop -c bbdev`，cwd=repoPath，
  已验证可用）；`nix` 在 `/nix/var/nix/profiles/default/bin`，
  `pnpm`/`node` 在 `/home/ROXY/.local/bin` —— runner service 的 PATH 通常很小，
  工作流里已有 Fix PATH 步骤兜底（见 §3.6 排障）。

两个方案：**方案 A（优先）** 注册到 `DangoSys/buckyball` 本体，需要 admin；
**方案 B（无 admin 时）** fork 到个人账号后在 fork 上注册与提交。先做 §1/§2
（A 与 B 在这两步的差异见 §5）。

## 1. 下载 actions-runner（本机 shell，以 ROXY 用户，不用 sudo）

1. 拿当前稳定版 x64 linux 包下载 URL（不写死版本号）：
   ```bash
   curl -s https://api.github.com/repos/actions/runner/releases/latest \
     | grep -oE 'https://[^"]+actions-runner-linux-x64-[^"]+\.tar\.gz' | head -1
   ```
   或者直接走 GitHub 网页注册向导（§2 的页面会给出当版本完整命令序列）。
2. 下载解压：
   ```bash
   mkdir -p ~/actions-runner && cd ~/actions-runner
   curl -o actions-runner-linux-x64-<版本>.tar.gz -L <上一步的 URL>
   tar xzf ./actions-runner-linux-x64-<版本>.tar.gz
   ```

## 2. 网页取得注册 token（GitHub 网页，需 admin —— 人工闸门 ①）

以有 admin 的账号打开：
`https://github.com/DangoSys/buckyball` → **Settings** → **Actions** →
**Runners** → **New self-hosted runner** → 选 **Linux** / **x64**。
页面上会显示一条含临时 token 的 `config.sh` 命令（token 有效期约 1 小时，
过期就重开页面再取）。**不要把 token 提交给任何文件/聊天记录。**

## 3. 配置与启动（本机 shell）

3.1 配置（在 `~/actions-runner` 下，ROXY 用户；token 来自 §2 网页）：

```bash
cd ~/actions-runner
./config.sh --url https://github.com/DangoSys/buckyball \
  --token <网页取得的 token> \
  --labels cpu-server
```

- label **必须精确是 `cpu-server`**（与 `bb-verify.yml` 的 `runs-on: cpu-server`
  匹配）；也可追加其他 label。
- 可加 `--unattended` 跳过交互问答；runner 名默认主机名即可。
- **config 不要用 sudo**（runner 目录与工作目录应属 ROXY）。

3.2 先以前台方式冒烟（不装服务）：

```bash
cd ~/actions-runner && ./run.sh
```

网页 Runners 页应从 Offline 变 **Idle**。确认后 Ctrl-C 停掉，进入 3.3。

3.3 持久化拉起（**无 sudo** —— 本机禁止走 svc.sh/systemd 系统服务；2026-08-30
已实际执行并验收，user-level systemd + linger 即可实现重启自愈）：

```bash
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/github-actions-runner.service <<'EOF'
[Unit]
Description=GitHub Actions self-hosted runner (bb-verify / cpu-server, fork mctang985211-coder/buckyball)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/home/ROXY/actions-runner
ExecStart=/home/ROXY/actions-runner/run.sh
Restart=on-failure
RestartSec=10
KillMode=process

[Install]
WantedBy=default.target
EOF

# 加固 drop-in（2026-09-06 首装，2026-09-07 复审改造；与本机实物一致）：
# 事故根因链（journal 实证；归因修正见 §4 末「run 34033051919 归因修正」）=
# systemd-oomd 杀掉单元内进程 → 主进程 code=killed,status=9/KILL → 单元确实重启了
# （Restart=on-failure 有触发，此前归因有误），但基础单元 KillMode=process 只给 run.sh
# 发信号，Worker/引擎（java、python3.12、iii）与旧 Runner.Listener 全部留在本单元 cgroup
# 里存活 → 旧 listener 仍占住 runner session → 新 listener 卡在
# "A session for this runner already exists / Conflict" 直到服务端 session TTL 过期。
# drop-in 让重启无条件、OOM 存活、并在每次启动前按 cgroup 精确清扫孤儿。
mkdir -p ~/.config/systemd/user/github-actions-runner.service.d
cat > ~/.config/systemd/user/github-actions-runner.service.d/hardening.conf <<'EOF'
[Unit]
StartLimitIntervalSec=0

[Service]
Restart=always
RestartSec=5
OOMPolicy=continue
ManagedOOMPreference=omit
TimeoutStopSec=30s
ExecStartPre=-/home/ROXY/code/bb_work/dsh-plugin/packages/verify-runner/scripts/runner-orphan-sweep.sh --kill
EOF
# 说明（2026-09-07 复审后的形态）：
#   ① ExecStartPre 不再写内联 `pkill -9 -f "<子串清单>"`，改为只调一个入仓脚本
#      `packages/verify-runner/scripts/runner-orphan-sweep.sh`（与 §8 watchdog 同一套路：脚本随
#      dsh-plugin 检出即就位，unit 里只出现路径）。旧的子串清单有三处缺陷：
#      (a) 误杀 —— `iii` 分支能命中任何 argv 含「iii」的 ROXY 进程（实测连做检查的探针
#          shell 都被命中），共享机上不可接受；(b) 漏杀 —— 真正常驻的会话进程 argv 是
#          `node --import tsx/esm apps/cli/src/bin.ts --profile headless`，「dsh --profile
#          headless」这个子串清不到它；(c) 漏杀 —— 20:34 事故的真实残留里 java 根本不在
#          清单中。脚本改按**归属事实**清扫：枚举本单元 cgroup 子树的 cgroup.procs，
#          杀伤面恰好等于「systemd 在 KillMode=control-group 下本该杀掉的那一集合」。
#   ② 内联串里的 `\.` 反斜杠会触发 systemd 告警
#      `hardening.conf:41: Ignoring unknown escape sequences`（每次 daemon-reload 都重刷
#      一遍，实测 22:41:49 / 23:37:08 多次）；脚本化后单元里不再有反斜杠，告警自然消失
#      （`systemd-analyze --user verify github-actions-runner.service` 现在零输出）。
#   ③ 脚本自带 fail-closed 闸门（路径/单元类型/uid/自身树/单元是否 active），默认模式是
#      **干跑**，所以 unit 里必须显式传 `--kill`；末尾的 `-` 前缀保证清扫失败绝不阻塞启动。
#      手工排障先跑 `runner-orphan-sweep.sh`（不带参数=干跑）看清单，再决定动不动手。
#   ④ 即便清扫，GitHub 服务端释放被 SIGKILL 掉的下线 session 仍需约 30-90s TTL（本机
#      20:34:49 首次 Conflict → 20:35:57 重连，实测 ~76s），故重启后短暂 offline 属正常，
#      随后自动回到 Listening for Jobs。
systemctl --user daemon-reload
systemd-analyze --user verify github-actions-runner.service   # 期望：零输出
systemctl --user enable --now github-actions-runner.service
systemctl --user status github-actions-runner.service   # 确认 active (running) + Drop-In 列出 hardening.conf
# ⚠ 改完 drop-in **不需要 restart，也不应 restart**：ExecStartPre 是在「每次启动的那一刻」
#   读取当前单元内容来执行的，`daemon-reload` 已让 systemd-manager 持有新的单元映像，所以下一次
#   自然重启（异常退出后的自动重启、或人工确认空闲后的 restart）就会用新清扫逻辑；正在跑的这次
#   进程不受任何影响。反过来，为了「让新 ExecStartPre 生效」而 restart 是本末倒置——那一下 restart
#   本身就会杀掉在飞 job（见 §4 第一条纪律）。
#   本次施工实况：2026-09-07 只做了 daemon-reload + systemd-analyze verify，未重启 runner
#   （MainPID 全程 819165、NRestarts=0 不变），新清扫在下次启动时才生效。
# 重启自愈：linger 让用户服务在未登录时也存活（本机 polkit 允许自助开启；
# 若被拒，用下面的退路）
loginctl enable-linger $USER && loginctl show-user $USER -p Linger
```

linger 被拒时的退路（登出不死 + 覆盖重启场景；仅当 `Linger=no` 时需要）：

```bash
cd ~/actions-runner && nohup ./run.sh > run.log 2>&1 &
( crontab -l 2>/dev/null; \
  echo '@reboot cd /home/ROXY/actions-runner && nohup ./run.sh >> run.log 2>&1 &' \
) | crontab -
```

说明：不要用 svc.sh（`sudo ./svc.sh install` 需要写 `/etc/systemd/system/`，
本机无 sudo 权限，此路不通）。

3.4 验证 runner 上线（任选其一）：

- 网页：Settings → Actions → Runners 列表中该 runner 显示 **Idle**；
- API（方案 B 已采纳时，本人的 fork 无需 admin）：
  `gh api repos/mctang985211-coder/buckyball/actions/runners --jq '.runners[] | {name,status,labels}'`；
  （方案 A 本体需 admin token，READ 权限会 403：
  `gh api repos/DangoSys/buckyball/actions/runners ...`）。

3.5 端到端冒烟：完成闸门 ②（配 secret）与闸门 ③（提交 bb-verify.yml）后，在
Actions 页对 `bb-verify` 手动 dispatch（输入一个真实 PR 号）跑一次。

3.6 排障：工具不在 PATH —— 现象：job 里 `nix/pnpm/node: command not found`。
工作流第一步已通过 `$GITHUB_PATH` 追加
`/nix/var/nix/profiles/default/bin` 与 `/home/ROXY/.local/bin`；若仍失败，检查
这两个路径在本机是否仍有效，或改用 `sudo systemctl edit` 给服务加 `Environment=`
/`PATH`。`bbdev` 本身无需上 PATH（插件自动走 `nix develop -c bbdev`，cwd=repoPath）。

## 4. 安全纪律

- **fork 上上游 workflow 一律 disabled，验证面唯一入口 = bb-verify**：本 fork 的 `check.yaml`
  与 `regression.yml`（上游交付的 CI）都必须处于 disabled 状态。理由：它们 `runs-on: check`
  label 在本 fork 不存在（本机 runner `amax` 只有 `cpu-server`），2026-09-06 实证 `regression.yml`
  因此累积 **11 个 run 永挂 queued**（占并发、误导观测）。禁用经
  `gh workflow disable regression.yml`（注：raw REST `POST .../workflows/<id>/disable` 在 fork 上返回
  404，`gh` 的 CLI 动词走另一条 preview 头路径可成功；已在 disabled 的 check.yaml 上复测同样 404，
  属 fork 侧端点行为而非本仓状态问题）。永挂的 queued run 用
  `POST .../actions/runs/<id>/cancel` 逐个撤销（202 受理）。新 run 一旦再现即按本节复操作。
- **红线：不得给 amax 加 `check` label。** 一旦 `amax` 带上 `check`，它就会认领 check.yaml /
  regression.yml 的 job，而这些 job 的第一步是上游 `.github/scripts/ci_repo_lock.sh prepare`——
  其 `repo_reset` 对主仓与 bbdev/bebop/buddy-mlir 执行 `git clean -ffd` + `reset --hard`，会
  **摧毁持久化热树 `/home/ROXY/bb-verify/buckyball` 的全部增量构建产物**（llvm build、workload 树、
  .venv、spike 等），把 Phase 3 的预热优势清零并触发数十分钟冷重构。且上游锁目录写死
  `/tmp/buckyball-ci`、网络假设 `ALL_PROXY=127.0.0.1:7890`，与 bb-verify 用的
  `/home/ROXY/bb-verify/bb-verify.lock` 是**两把不同的锁、互不互斥**——两条 CI 一旦并发会同时
  动同一棵树。故 `amax` 的 label 集必须严格是 `self-hosted,Linux,X64,cpu-server`，**永远不加
  `check`**。
- LLM key **只能**经 repo secret `DEEPSEEK_API_KEY` 注入（闸门 ②），workflow 与
  文档里不得出现明文 key（本目录文件已遵守）。
- self-hosted runner 对本机有完全访问权：只用于可信仓库/自有 PR；不要让它接收
  公开仓库来自陌生 fork 的 `pull_request` 事件（Phase 3 启用前需评估）。
- runner service 用户是 ROXY：job 能读写 ROXY 可写的一切（包括本机两个检出仓），
  这是方案的现实代价，见 §5 与 bb-verify.yml 头注。
- **restart runner 前必须先确认空闲**（`gh api repos/mctang985211-coder/buckyball/actions/runners`
  看 busy；Restart=always 意味着任何异常退出都会自动重启并触发清扫，在飞 job 会被杀——这是
  已知取舍，OOM 事故的自动恢复优先）。**人工 restart 的具体动作序列**（三条都过了才允许动手）：
  ```bash
  R=mctang985211-coder/buckyball
  # ① 没有在飞/排队的 bb-verify run（两次单值查询；REST 不支持 status=a,b 逗号多值）
  gh api "repos/$R/actions/runs?status=in_progress&per_page=50" | jq -r '.workflow_runs[]|"\(.name) \(.status)"'
  gh api "repos/$R/actions/runs?status=queued&per_page=50"      | jq -r '.workflow_runs[]|"\(.name) \(.status)"'
  # ② runner 报 idle（不是 offline/busy）
  gh api "repos/$R/actions/runners" --jq '.runners[]|{name,status,labels:[.labels[].name]}'
  # ③ 本机没有会话与引擎进程残留
  pgrep -au "$USER" -f '[R]unner\.Worker|[d]sh --profile headless|[i]ii' || echo idle
  systemctl --user restart github-actions-runner.service   # 三条全空才执行
  ```
  等不到空闲就先 cancel 那条 run（`POST .../actions/runs/<id>/cancel`）再 restart，别直接
  `systemctl --user stop/restart` 打断它。补充两条同源纪律：① 不要用 `--kill --force` 绕过脚本的
  「单元仍 active」闸门去手工清扫——那个闸门挡的正是在飞 job；② 手工排障一律先干跑
  （`runner-orphan-sweep.sh` 不带参数即干跑，只打印 WOULD-KILL 清单，不杀），确认命中集正确
  再动。反例的代价是实打实的：一次误 restart 会把正在跑的 bb-verify job 打成 INFRA。
- **孤儿清扫的杀伤面纪律**：清扫只允许以「本单元 cgroup 子树」为边界（脚本已内置），**不得**
  改回按 argv 子串 pkill。脚本的四条硬约束都是 fail-closed：目标单元必须是普通 `.service`
  （`user@<uid>.service` / `init.scope` / `*.slice` / `*.target` 一律拒绝——那类目标的 cgroup
  就是整个用户会话）、ControlGroup 解析结果必须落在 `user@<uid>.service/` 之下且末级等于单元名、
  只杀 euid 自己的进程、永远排除自身与自己的祖先后代树。
- **`ManagedOOMPreference=omit` 的作用域要说准**：它只影响 **memory-pressure 驱动的 systemd-oomd
  的选杀**（把本单元从候选里剔除），**不保证内核 OOM killer 不挑本单元的子进程**；其端到端收益
  在本机**未实证**——20:34 那次虽然正是 oomd 路径（也就是 omit 声称能影响的那一类事件），但当时
  这个 drop-in 还没装（drop-in 首装于 22:36 之后），所以「装上之后能否避免同型事件」从未被观测过，
  真正的内核 OOM 场景更无对照。不要把「加了这一行」当成 OOM 免疫来推理。

### run 34033051919 归因修正（2026-09-07，按 journal 原文重述因果）

先前文档与本 drop-in 头注里「**`Restart=on-failure` 永不触发**」的说法归因不准，现更正。
journal 的实证序列（2026-09-06，本机 `journalctl --since 20:34 --until 20:36`）：

```
20:34:31  github-actions-runner.service: systemd-oomd killed some process(es) in this unit.
20:34:31  Main process exited, code=killed, status=9/KILL
20:34:31  Failed with result 'oom-kill'.
20:34:31  Unit process 3316678 (python3.12) remains running after unit stopped.
20:34:31  Unit process 3289889 (java)         remains running after unit stopped.
20:34:31  Unit process 3316579 (iii)          remains running after unit stopped.
20:34:41  Scheduled restart job, restart counter is at 1.
20:34:49  run.sh[3316777]: A session for this runner already exists.
20:34:49  run.sh[3316777]: Runner connect error: Error: Conflict. Retrying until reconnected.
20:35:57  run.sh[3316777]: Runner reconnected.  → Listening for Jobs
```

- **`Restart=on-failure` 那次确实触发了**（`Failed with result 'oom-kill'` →
  `Scheduled restart job, restart counter is at 1`）。`run.sh` 把 helper 退出码映射成
  `exit 0`（run.sh:26-27）只在「helper 自己正常退出」那条路上才让 systemd 看不到失败；
  这次主进程是被 SIGKILL 的，属于 failure，重启逻辑没被绕过。
- **孤儿化的真凶是两条**：(1) `KillMode=process` 下 Worker/引擎（java、python3.12、iii）
  不被连带清理，留在本单元 cgroup 内继续存活；(2) 残留的旧 `Runner.Listener` 仍占住服务端
  runner session，新 listener 因此卡在 `Conflict` 约 **76s**（20:34:49 → 20:35:57）才恢复
  listening。job 正是在这段「单元已起、但没人认领 job」的窗口里失去归属的。
- 因此修复的重心从「让重启更激进」移到「**重启时把上一代的 cgroup 残留清干净**」——这也解释了
  为什么 §3.3 的 ExecStartPre 要按 cgroup 精确清扫，而不是继续往 pkill 清单上打补丁。

## 5. 方案 B（无 admin）：fork 实施要点

历史裁决：方案 A（注册到 `DangoSys/buckyball` 本体）需 org/repo admin 且从未执行
（预检实证当前账号 READ），裁决 = 方案 B（fork），原对照表的方案 A 列随之删除。

前提：`DangoSys/buckyball` 是 PUBLIC（预检已确认），个人账号可在网页 fork。

| 环节                      | 方案 B（fork）实施                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 注册 runner               | 在 **fork 的** Settings → Runners，`--url https://github.com/<你的用户名>/buckyball`；label 必须精确 `cpu-server`（label 按仓库注册）                               |
| workflow 提交位置         | fork 的 `.github/workflows/bb-verify.yml`；fork 的 Actions 页需手动启用 workflow                                                                                    |
| secret `DEEPSEEK_API_KEY` | 配在 **fork** 仓库（secrets 按仓库隔离）                                                                                                                            |
| PR 上下文                 | PR 在上游：改为 `--repo DangoSys/buckyball`（上游是 PUBLIC，fork 的 GITHUB_TOKEN 可读；gh 免 token 也可读公共库）                                                   |
| checkout 语义             | run 取的是 PR head（bb-verify.yml `Prepare persistent repo` 步 fetch `refs/pull/<N>/head`）；dsh-plugin 物料为本机 `cp -a` staging——两者均不依赖 fork main 同步上游 |
| 会话/产物                 | fork Actions → run → Artifacts (`dsh-sessions`)                                                                                                                     |

历史裁决：原「dispatch 前先用网页 "Sync fork" 同步上游」前置已删除——bb-verify.yml 的
dsh-plugin 走本机 `cp -a`、PR 内容走 `refs/pull/N/head`，均不依赖 fork main 同步上游。

方案 B 的额外代价：验证的是 fork 的副本（多一层同步心智）；`pull_request`
触发（Phase 3）在 fork 上只能收到 fork 自己的 PR 事件，验证上游 PR 须保持
workflow_dispatch + 显式 `gh pr checkout` 的组合。

## 6. 闸门清单

1. **闸门 ①（GitHub 网页 + 本机 shell）**：按 §2 取 token → §3 注册并启动
   runner，确认 Idle。需 admin 账号（当前账号 READ，预检已证实）。
2. **闸门 ②（GitHub 网页）**：仓库 Settings → Secrets and variables → Actions →
   New repository secret：名 `DEEPSEEK_API_KEY`，值取自本机
   `~/code/bb_work/buckyball/.dsh/.env` 中同名变量（复制粘贴，不落聊天/文档）。
3. **闸门 ③（git）**：把 `packages/verify-runner/ci/bb-verify.yml` 提交为
   `.github/workflows/bb-verify.yml`（方案 A 提交进 DangoSys/buckyball，方案 B
   提交进 fork），随后按 §3.5 dispatch 冒烟。

## 7. 持久化 CI 工作区（Phase 3，2026-08-30 增补）

bb-verify 从 Phase 3 起改为**持久化根模式**（对齐上游 `check.yaml` 的
`~/Code/buckyball` + `ci_repo_lock.sh` 持久化先例）：验证本体不在 runner `_work`
的临时 checkout 里跑，而在固定路径 `/home/ROXY/bb-verify/buckyball`（与用户的
buckyball 工作副本 `~/code/bb_work/buckyball` 完全隔离，只被 workflow 与
bootstrap 脚本写入）。构建产物跨 run 保留，每 run 只做增量构建。

### 7.1 一次性 bootstrap（runner 重建/换机时人工跑）

```bash
bash ~/code/bb_work/dsh-plugin/packages/verify-runner/ci/bootstrap-persistent-root.sh
```

脚本幂等（已存在的产物自动跳过），内部依次完成：

| 步骤                                      | 2026-08-30 首构实测 | 说明                                                                                                                         |
| ----------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| clone fork main → 持久化根                | 24s                 | origin 指向 fork，PR head 可直接 fetch                                                                                       |
| `git submodule update --init --recursive` | ~50min              | chipyard/firesim/rocket-chip/buddy-mlir(+llvm) 等大子模块；网络 reset 时重跑续传                                             |
| `nix build`                               | 4.5s                | nix store 已热                                                                                                               |
| bbdev api venv（进 `bbdev/` 的 devShell） | 2:05                | shellHook 建 `bbdev/api/.venv`（pip 装 motia+iii-sdk，bbdev 脚本模式的 iii/motia 引擎依赖）；从 buckyball 根 devShell 不会建 |
| bebop spike（进 `bebop/` 的 devShell）    | ~6min               | shellHook 克隆 riscv-isa-sim 到 `bebop/src/nodes/bemu/native/spike`（bemu Rust 构建硬依赖）                                  |
| `bbdev config --install`                  | 15s                 | 生成 `examples/chips/<chip>/configs/generated/`                                                                              |
| `bbdev compiler --build '--chip toy'`     | 数十分钟级（冷树）  | LLVM/MLIR/clang 源码构建到 `buddy-mlir/llvm/build` + `buddy-mlir/build/toy`；workload 构建的 CMake 硬依赖                    |
| `bbdev workload --build '--chip toy'`     | 分钟级（冷树）      | 产出 `bb-tests/output/toy/workloads/`（bemu batch 的搜索根）                                                                 |

### 7.2 每 run 固化在 workflow 里的 provision 序列（增量）

`Prepare persistent repo`（flock + fetch PR head + 增量 submodule update）→
`nix build` → `bbdev config --install` → `bbdev compiler --build '--chip toy'` →
`bbdev workload --build '--chip toy'` → 验证 agent 提交的
`bbdev bebop-bemu --batch '--chip toy --test elf-tests --clean-before'`。

热树各步为秒到分钟级；与上游 chip-check 的顺序一致，唯一差别是不整体
`git clean`（保住预热产物，测试产物干净性由 `--clean-before` 保证）。

### 7.3 排障速查

- `missing …/generated/bemu/Cargo.toml; run bbdev config --install` → 持久化根漏跑
  config --install（workflow 已含）。
- `missing Spike at bebop/src/nodes/bemu/native/spike` → 跑 bootstrap 脚本或手动
  `cd $ROOT/bebop && nix develop -c true`。
- `FileNotFoundError: .venv/bin/motia` → 跑 bootstrap 脚本或手动
  `cd $ROOT/bbdev && nix develop -c true`。
- workflow 第 3 步对持久化根与上述两个一次性产物做存在性 fail-fast，缺失时按
  报错提示跑 bootstrap 脚本即可。

## 8. bb-verify watchdog（结论通道最外层兜底，2026-09-06 增补）

即便有 report 伴生作业，仍有「整个 workflow 没正常收尾、连 hosted report 也没跑起来」的更深
故障（并发把 run 卡 queued、YAML 解析失败、runner 长期 offline 无人认领 job）。本机装一个
用户级 systemd timer 兜底：脚本在 `packages/verify-runner/scripts/bb-verify-watchdog.sh`（入仓），
unit 在本机 `~/.config/systemd/user/`。

- 安装（本机 shell，无 sudo）：
  ```bash
  # 脚本随 dsh-plugin 检出即就位（chmod +x 已在仓库）
  cat > ~/.config/systemd/user/bb-verify-watchdog.service <<'UNIT'
  [Unit]
  Description=bb-verify watchdog (INFRA reflow backstop for the fork verification surface)

  [Service]
  Type=oneshot
  ExecStart=%h/code/bb_work/dsh-plugin/packages/verify-runner/scripts/bb-verify-watchdog.sh
  SuccessExitStatus=0 1
  TimeoutStartSec=180
  Nice=10
  UNIT
  cat > ~/.config/systemd/user/bb-verify-watchdog.timer <<'UNIT'
  [Unit]
  Description=Run bb-verify-watchdog every 10 minutes

  [Timer]
  OnCalendar=*:0/10
  RandomizedDelaySec=60
  Persistent=true
  Unit=bb-verify-watchdog.service

  [Install]
  WantedBy=timers.target
  UNIT
  systemctl --user daemon-reload
  systemctl --user enable --now bb-verify-watchdog.timer
  systemctl --user list-timers bb-verify-watchdog.timer   # 看下次触发
  ```
- 判据（五条；①②③ 命中即向归属 PR 贴首行 `VERDICT: INFRA`，独立 marker
  `bb-verify:watchdog run=<id> attempt=<n>`；④⑤ 不贴 PR，只写 journal + `exit 1`）：
  ① runner offline 连续 2 周期（阈值避开一次 restart 的 30-90s session-TTL 重连窗口；状态存
  `~/.local/state/bb-verify-watchdog/offline_streak`）。找「被卡住的那条 run」用**两次单值**
  查询（`status=in_progress`、`status=queued`）——REST 的 `status=`/`event=` **不支持逗号多值**
  （2026-09-07 实测：`status=completed` 单值 93 条，`status=completed,queued` 逗号多值
  total=0），而旧代码正是 `event=pull_request,workflow_dispatch&status=queued,in_progress`，
  恒空集 ⇒ 该判据的报告面一直是死代码；
  ② bb-verify run queued > 30min，且**贴前先查有没有 in_progress 的 bb-verify run**：本机只有
  一台 self-hosted（单 slot）+ concurrency 串行化，「排在别人后面」是正常排队不是故障，有
  在跑的就站开；命中的标签写作 `queued>30min(no-run-in-progress)`，让读评论的人一眼看出区分
  口径；
  ③ completed/failure 且本 run 时间窗内 PR 无任何 `^VERDICT`；
  ④ **fork 部署物料漂移**：`gh api repos/<fork>/contents/.github/workflows/bb-verify.yml?ref=main`
  取 raw 与本机 `packages/verify-runner/ci/bb-verify.yml` 比 sha256，不等 = 线上跑的根本不是本机这份
  判定逻辑（2026-09-07 的「第五判定块线上不存在」就是这个形态）。漂移没有可归属的 run/marker，
  故**不贴 PR**：journal 打 `DRIFT:` 行 + `exit 1`。远端/本机任一侧读不到只记 WARN、**不算**
  漂移（不把 API 故障报成部署事故）；远端一律**落文件**再算哈希，不能用
  `var=$(gh api …)`——命令替换剥掉结尾换行会把正常文件算成不等（假漂移）。
  ⑤ **runner labels 红线**：本 fork 那台 self-hosted runner（`amax`）的 label 集**必须严格等于**
  `self-hosted,Linux,X64,cpu-server`——一个都不能多。防的就是「好心人给 amax 加 label」：一旦带上
  上游用的 `check`，amax 会去认领 check.yaml/regression.yml 的 job，其首步
  `.github/scripts/ci_repo_lock.sh prepare` 的 `repo_reset` 对主仓与 bbdev/bebop/buddy-mlir 执行
  `git clean -ffd` + `reset --hard`，摧毁持久化热树 `/home/ROXY/bb-verify/buckyball` 的全部增量产物，
  且上游锁 `/tmp/buckyball-ci` 与 bb-verify 锁 `/home/ROXY/bb-verify/bb-verify.lock` 两把互不互斥、
  并发同动一棵树（见 §4 红线）。实现：直接复用判据①已抓的 `runners_json`，用 jq 把每台 runner 的
  label 名集合排序后与规范集（`$CANON_LABELS_JSON`，可 `BB_VERIFY_CANON_LABELS` 覆盖）比对，不相等
  → journal 打 `LABELS REDLINE:` 行（`check` 命中另点名一条）+ `exit 1`；带 `check` 的那台单列一条
  醒目处置提示。与④同为**不贴 PR**（部署级事实，无 run 可挂 marker）。两种「拿不到」分开记：
  API 调用失败或响应体为空 → 只记 WARN、**不算**命中（绝不把「取不到」臆断成「有非法 label」）；
  API 成功但 `runners` 是空数组 → 逐台比对的循环没有台可比，落 `criterion5(labels) OK: 0 runner 台…`
  这一支，`LABELS_BAD` 保持 0、本判据不响（判据①的 offline 面同样要求 `total_count>0`，也不响；
  「runner 被删」这个形态由判据②兜——没有 runner 认领，bb-verify run 会一直 queued 过 30min）。
  ⚠ 只读报警，不在脚本里动 runner 配置（改 label 属本机 runner 操作）。jq 程序一律写成
  `.runners[] | ...` 的**流式**形态逐台输出不相等者；不写 `[ .runners[] ... ]` 数组构造——
  字符串里的 `[...]` 不是语法括号，外层 `[` 收不到配对的 `]` 会让 jq 编译失败，而编译失败在本判据
  里表现为「offenders 恒空」，红线就此永不触发（静默死代码）。
- 时间窗口径：①②③ 与贴前核对一律「本 run created_at 起」，且比较字段必须写
  `(.createdAt // .submittedAt)`——REST 的 reviews 面**没有** `createdAt`（只有 `submittedAt`），
  单取 `.createdAt` 对 review 恒 null ⇒ jq 里 `null >= "<串>"` 恒 false ⇒ review 面的结论永远
  进不了窗口。`bb-verify.yml` 里三处同口径，四处必须一起改，任何一处回退都会让那一面重新变盲。
- 不抢通道：贴前二次核对「窗内真 PASS|FAIL」与「本 run 既有 INFRA（ci-error 或 watchdog）」，
  任一存在即站开；PR 归属取不到（force-push 后 sha 失联）则只写 journal，不臆造 PR 号。两处
  核对都是 **fail-closed** 的：探测调用本身失败（created_at 取不到 / jq 没给出数字）同样站开
  attempt 一律不混用）。marker 匹配只到 `run=<id> `：这与 workflow 侧**同一口径**——受控红
  （run 34053805262）之后 workflow 的 marker 也改成只含 `run=`（attempt 移到正文做审计），
  去重键统一为 run_id ⇒ 一条 run 全程至多一条 INFRA，重跑走 PATCH 更新同一条、正文更新而非
  新贴。watchdog 据此一次覆盖「机内回流步 / hosted report / 历次 attempt」三种既有贴法。
- **③ 与 workflow 侧的正则刻意不对称**（唯一一处不对称，别去「修正」它）：workflow 那 4 处
  （verdict-gate grep / stdout 解析后的 PR 回退查询 / 评论在场门禁 / 机内+hosted 两处站开探测）
  只认 `PASS|FAIL`，好让 INFRA 不被当作结论、hosted report 能 PATCH 机内已贴的那一条；watchdog
  判据③认 `PASS|FAIL|INFRA`，因为它问的是「这条 run 有没有留下**任何**结论」，INFRA 也算留痕。
- 只读为主，唯一写操作是贴 PR 评论；不碰持久根、不 pkill、不重启任何服务。API 走**直连**
  （api.github.com 实测 200，无需代理）。**systemd-user 上下文没有代理**：`HTTPS_PROXY` 是
  交互式 shell（`~/.bashrc` 一类）里设的，user unit 与 timer 不继承它，所以 unit 里看到的网络
  路径与手工 shell 里跑的不是同一条——别拿 shell 里「要挂代理才通」的结论去推断 unit 内不通，
  也别为此往 unit 里加 `Environment=HTTPS_PROXY=`；脚本末尾的代理探测是独立诊断项，它报
  `HTTPS_PROXY unset` 是**正常状态**而不是故障。每个 gh 调用自带 `timeout 20`（整轮天花板是
  `TimeoutStartSec=180`，单个调用挂死会把同轮其余判据一起吃掉）。
- 干跑验证：`bash scripts/bb-verify-watchdog.sh --dry-run`（只打印、不贴、不写状态文件；
  判据④⑤在 dry-run 下同样会 `exit 1`——它们不写任何东西，dry 与否都该响）。
- ⚠ 上面 unit 模板里的 `SuccessExitStatus=0 1` 会把判据④⑤的 `exit 1` 记成成功（本机现物就是
  `0 1`），所以**部署级红线的信号面是 journal 的 `DRIFT:` / `LABELS REDLINE:` 行**，不是 unit 的
  exited 状态：`journalctl --user -u bb-verify-watchdog.service -n 200 | grep -E "DRIFT|LABELS REDLINE"`。
  若想让这些红线把 unit 自己染红，就从 `SuccessExitStatus` 里去掉 1 —— 那是本机 unit 改动，需人工
  执行并 `systemctl --user daemon-reload`，不随脚本入仓生效。
