#!/usr/bin/env bash
# bb-verify-watchdog.sh —— bb-verify 结论通道的“最外层”兜底探针（轻量版）
#
# 定位：fork / 本机部署物料，非上游交付物（与 ci/ 下其他物料同一声明）。
#
# 它补的是 report 伴生作业也覆盖不到的“更深一层”故障：当整个 workflow 没能正常收尾、
# 或连 hosted report 作业都没跑起来时（并发把 run 卡在 queued、YAML 解析失败、report
# 作业自身异常、runner 长期 offline 导致 job 无人认领），PR 上就会出现“既没有 PASS/FAIL，
# 也没有任何 INFRA”的空窗。本脚本以只读 API 巡检下列判据，命中即向对应 PR 贴一条首行
# `VERDICT: INFRA` 的评论（前缀与 report/回流步一致），并把结论写进 journal。
#
# 判据（五条巡检；①②③ 命中即贴 PR 评论，④⑤ 不贴 PR，只写 journal + exit 1）：
#   1) runner offline 连续 2 个周期（跨调用状态记在 $STATE_DIR/offline_streak）——
#      20min 的门槛避开一次正常 restart 的 session-TTL 重连窗口（实测约 30-90s）。
#      归属对象 = 最新一条仍在等 runner 的 bb-verify run。取它时**不能**用
#      `?event=a,b&status=c,d`：REST 的 event/status 不支持逗号多值（2026-09-07 实测
#      `status=completed` 单值 93 条、`status=completed,queued` 逗号多值 total=0），旧写法
#      恒空集 → “找那条被卡住的 run”永远拿不到东西，本判据的报告面一直是死代码。现在
#      改成两次单值查询（in_progress、queued）+ 客户端 jq 按 workflow 名过滤。
#   2) 某条 bb-verify run 处于 queued 超过 30min。**贴之前先看有没有 in_progress 的
#      bb-verify run**：本机只有一台 self-hosted（单 slot）+ concurrency 串行化，一条
#      queued 而另一条 in_progress 是正常排队，不是故障——不加这道核对就会每 10min 把
#      “前面有人在跑”误报成基础设施异常。命中的判据标签里写明 (no-run-in-progress)。
#   3) 某条 bb-verify run 已 completed 且 conclusion=failure/cancelled/timed_out，
#      但本 run 时间窗内 PR comments∪reviews 首行没有任何 ^VERDICT: 结论（PASS/FAIL/INFRA）。
#      这一处正则**刻意含 INFRA**（workflow 侧那 4 处门禁/站开探测都只认 PASS|FAIL）：
#      watchdog 问的是“这条 run 有没有留下任何结论”，INFRA 也算留痕，有则不重复补报；
#      workflow 侧排除 INFRA 则是为了让 hosted report 能 PATCH 机内已贴的那一条。
#      不对称是设计，不是笔误，两侧不要向对方看齐。
#   4) fork 部署物料漂移：fork main 的 .github/workflows/bb-verify.yml 与本机
#      verify-runner/ci/bb-verify.yml 必须逐字节一致（比 sha256）。漂移 = 线上跑的压根
#      不是本机这份判定逻辑（2026-09-07 的“第五判定块线上不存在”事故形态）。它不归属
#      任何 PR（仓级/部署级事实，没有 run 可挂 marker），所以**不贴 PR 评论**：写 journal
#      （DRIFT 行）+ exit 1。⚠ 本机 unit 里的 SuccessExitStatus=0 1 会把 exit 1 也记成
#      成功，所以漂移的信号面是 journal 的 DRIFT 行
#      （`journalctl --user -u bb-verify-watchdog.service`），不是 unit 的 exited 状态；
#      要让 unit 自己变红就得从 SuccessExitStatus 里去掉 1（本机 unit 改动，不随脚本生效）。
#   5) runner labels 红线（部署级红线，与④同为不贴 PR 的 journal + exit 1 判据）：本 fork 那台
#      self-hosted runner（amax）的 label 集**必须严格等于** self-hosted,Linux,X64,cpu-server——
#      一个都不能多。防的是「好心人给 amax 再加一个 label（尤其 `check`）」：一旦 amax 带上
#      `check`，它就会认领本 fork 里那些 `runs-on: check` 的上游 workflow（check.yaml /
#      regression.yml），而这些 job 的第一步是上游 .github/scripts/ci_repo_lock.sh prepare，其
#      repo_reset 对主仓与 bbdev/bebop/buddy-mlir 执行 git clean -ffd + reset --hard，会**摧毁持久化
#      热树 /home/ROXY/bb-verify/buckyball 的全部增量构建产物**，且上游锁目录 /tmp/buckyball-ci 与
#      bb-verify 用的 /home/ROXY/bb-verify/bb-verify.lock 是两把互不互斥的锁、并发会同时动同一棵树
#      （见 runner-setup.md §4 红线）。它同④一样是仓级/部署级事实、没有可归属的 run/marker，所以
#      **不贴 PR 评论**：写 journal（LABELS 行）+ exit 1。两种「拿不到」分开记：API 调用失败或响应
#      体为空 → 只记 WARN、**不算**命中（不把 API 故障报成部署事故，也绝不把「取不到」臆断成
#      「有非法 label」）；API 成功但 runners 是空数组 → 逐台比对没有台可比，落 OK 行（0 台），
#      本判据同样不响——「runner 被删」这个形态由判据②兜（没有 runner 认领，run 会一直 queued）。
#      ⚠ 这条只读 API 报警，不去动 runner 配置（改 label 属本机 runner 操作，不随脚本生效）。
#
# 时间窗口径（①②③ 与贴前二次核对共用）：一律「本 run created_at 起」，且比较字段必须写
# (.createdAt // .submittedAt)——REST 的 reviews 面没有 createdAt（只有 submittedAt），
# 单取 .createdAt 对 review 恒 null → jq 里 `null >= "<串>"` 恒 false → review 面的结论
# 永远进不了窗口（2026-09-07 实测 PR #26 的 review 对象无 createdAt 键）。bb-verify.yml
# 里三处同口径，四处必须一起改，不得一处回退。
#
# 幂等与不抢通道：贴之前先看时间窗内是否已有真 PASS|FAIL（有 → 站开）或本 run 的既有
# INFRA（ci-error 或 watchdog marker，有 → 站开，交给 workflow 自己的报告做主）。watchdog
# 用**独立的 marker 命名空间** `bb-verify:watchdog ...`，不去 PATCH workflow 的 ci-error 评论。
# marker 匹配串刻意只到 `run=<id> `（**不带 attempt**）——这与 workflow 侧现在是**同一套口径**：
# 2026-09-07 受控红之后，workflow 的 marker 也改成只含 run=（attempt 移到正文做审计），去重键
# 统一成 run_id，一条 run 全程至多一条 INFRA、重跑走 PATCH 更新同一条。watchdog 据此匹配即
# 覆盖 workflow 两侧（机内回流步与 hosted report）与历次 attempt 贴过的任意一条。
# 二次核对是 **fail-closed** 的：探测调用本身失败（created_at 取不到 / jq 没给出数字）时
# 一律站开不贴——“不知道有没有结论”不等于“没有结论”，盲贴有把真 PASS|FAIL 盖成 INFRA 的
# 风险（判据 1/2/3 里唯一“宁可漏报”的方向）。
# 每次 gh 网络调用带 `timeout 20`：unit 的 TimeoutStartSec=180 是整轮天花板，单个调用挂死
# 会把同轮其余判据一起吃掉。
#
# PR 归属：run 对象不暴露 workflow_dispatch 的 pr_number（REST 已验证：.inputs 恒为 null），
# 故按 (a) commits/<head_sha>/pulls[0].number（pull_request 流可靠路径）→ (b) head_commit
# 消息里的 “Merge pull request #N”（dispatch-after-merge 兜底）解析；两者都给不出 → 只写
# journal，绝不臆造 PR 号。
#
# 安全：只读为主，唯一写操作是往 PR 贴评论（POST issue comment）。不碰持久根、不 pkill、
# 不重启任何东西。凭据走 gh 已存的 hosts.yml；网络直连即可（api.github.com 实测 200，
# 无需代理；systemd-user 上下文里 HTTPS_PROXY 本就未设）；脚本末尾的代理探测是独立诊断项，
# 不影响 API 调用。
#
# 用法：
#   bb-verify-watchdog.sh            # 正常巡检（贴评论 + 写 journal）
#   bb-verify-watchdog.sh --dry-run  # 只判定并打印，不贴评论、不写状态文件
#   BB_VERIFY_REPO=owner/repo bb-verify-watchdog.sh   # 覆盖默认仓库
#   BB_VERIFY_LOCAL_CI=/path/to/bb-verify.yml         # 覆盖判据④的本机对照物
#   BB_VERIFY_REMOTE_CI_PATH=... / BB_VERIFY_REF=...  # 覆盖判据④的远端路径与 ref
#
# 退出码：0 = 未命中任何部署级红线；1 = 判据④（fork 部署物料与本机不一致）或判据⑤（runner labels
# 红线）命中。①②③ 只贴评论/写 journal，不改退出码；--dry-run 下判据④⑤同样会 exit 1（它们不写
# 任何东西，dry 与否都该响）。

set -uo pipefail

DRY_RUN=0
[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

REPO="${BB_VERIFY_REPO:-mctang985211-coder/buckyball}"
WORKFLOW_NAME="${BB_VERIFY_WORKFLOW:-bb-verify}"
# queued 超时阈值（秒）与 offline 连续周期阈值
QUEUED_STALE_SECS="${BB_VERIFY_QUEUED_STALE_SECS:-1800}"   # 30min
OFFLINE_STREAK_LIMIT="${BB_VERIFY_OFFLINE_STREAK:-2}"
# 只回看最近这段时间内的 completed run（判据 3），避免每 10min 重扫全部 history
LOOKBACK_HOURS="${BB_VERIFY_WATCHDOG_LOOKBACK_HOURS:-6}"
# 单次 gh 调用的硬超时（秒）。
GH_TIMEOUT_SECS="${BB_VERIFY_GH_TIMEOUT:-20}"
# 判据④的对照物：默认从脚本自身位置推出同仓的本机部署物料（不写死用户目录）。
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCAL_CI="${BB_VERIFY_LOCAL_CI:-$SELF_DIR/../ci/bb-verify.yml}"
REMOTE_CI_PATH="${BB_VERIFY_REMOTE_CI_PATH:-.github/workflows/bb-verify.yml}"
REMOTE_REF="${BB_VERIFY_REF:-main}"
# 判据⑤（runner labels 红线）：本 fork self-hosted runner 唯一合法的 label 集，严格相等、
# 一个都不能多。写成**已排序**的 JSON 数组供 jq 直接比对（jq 的 sort 与元素顺序无关）。
CANON_LABELS_JSON="${BB_VERIFY_CANON_LABELS:-[\"Linux\",\"X64\",\"cpu-server\",\"self-hosted\"]}"

STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/bb-verify-watchdog"
mkdir -p "$STATE_DIR" 2>/dev/null
STREAK_FILE="$STATE_DIR/offline_streak"

# 所有 mktemp 产物登记进 TMPFILES，由 EXIT/INT/TERM trap 统一清理（脚本有多个提前 return）。
TMPFILES=()
cleanup() { [ ${#TMPFILES[@]} -gt 0 ] && rm -f "${TMPFILES[@]}"; return 0; }
trap cleanup EXIT INT TERM
mktmp() { local f; f="$(mktemp)" || return 1; TMPFILES+=("$f"); printf '%s' "$f"; }

log() { echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"; }

now_epoch() { date -u +%s; }
# 解析失败**不**返回 0（0 = 1970，会让 age 变成几十亿秒 → 假阳性“queued 超 30min”），
# 而是非零退出 + 空输出，由调用方的 `||` 守卫跳过该 run。
iso_to_epoch() { date -u -d "$1" +%s 2>/dev/null; }

# 数字型探测结果的守卫：空 / 非数字 = 探测失败（区别于合法的 0）。
is_int() { case "${1:-}" in ''|*[!0-9]*) return 1;; *) return 0;; esac; }

# gh 包装：每次网络调用带硬超时；所有网络调用失败都不致命（set -uo，无 set -e）。
gha() { timeout "$GH_TIMEOUT_SECS" gh api "$@"; }
ghp() { timeout "$GH_TIMEOUT_SECS" gh pr "$@"; }

resolve_pr() {
  # $1 = run_id ; prints PR number or nothing
  local run_id="$1"
  local head_sha ev pr
  read -r ev head_sha < <(gha "repos/$REPO/actions/runs/$run_id" \
    --jq '"\(.event) \(.head_sha)"' 2>/dev/null) || return 0
  # (a) 关联 PR（pull_request 流可靠）：取最小号（发起 PR）
  pr=""
  [ -n "${head_sha:-}" ] && pr=$(gha "repos/$REPO/commits/$head_sha/pulls" \
        --jq '[.[].number] | min // empty' 2>/dev/null)
  if [ -z "$pr" ]; then
    # (b) dispatch-after-merge 兜底：head_commit 消息里的 “pull request #N”
    pr=$(gha "repos/$REPO/actions/runs/$run_id" --jq .head_commit.message 2>/dev/null \
          | grep -oE 'pull request #[0-9]+' | grep -oE '[0-9]+' | head -1)
  fi
  printf '%s' "${pr:-}"
}

# 本 workflow 的 run 清单（每行 "id attempt status created_at"）。status 用**单值**查询
# （REST 不支持逗号多值，见头注判据 1）；workflow 名过滤在客户端 jq 做。
runs_by_status() {
  gha "repos/$REPO/actions/runs?status=$1&per_page=30" 2>/dev/null \
    | jq -r --arg w "$WORKFLOW_NAME" \
        '.workflow_runs[] | select(.name==$w) | "\(.id) \(.run_attempt) \(.status) \(.created_at)"'
}

post_infra() {
  # $1 = PR  $2 = run_id  $3 = attempt  $4 = 触发判据标签  $5 = 细节一句话
  local pr="$1" run_id="$2" att="$3" crit="$4" detail="$5"
  local marker="<!-- bb-verify:watchdog run=$run_id attempt=$att -->"
  local job_url="https://github.com/$REPO/actions/runs/$run_id"

  if [ -z "$pr" ]; then
    log "SKIP(post) no-resolvable-PR for run=$run_id ($crit) -- journal only"
    return 0
  fi
  # 时间窗：本 run created_at 起。下面两处二次核对是「不抢通道」的唯一依据，本身 fail-closed：
  # 探测失败（拿不到 created_at / jq 没给出数字）一律站开不贴。
  local created; created=$(gha "repos/$REPO/actions/runs/$run_id" --jq .created_at 2>/dev/null)
  if [ -z "$created" ]; then
    log "STAND-DOWN PR#$pr run=$run_id ($crit): created_at probe failed -- fail-closed, not posting"
    return 0
  fi
  # 已有真 PASS|FAIL → 站开（绝不覆盖真结论）。reviews 面只有 submittedAt，见头注窗口口径。
  local real; real=$(ghp view "$pr" --repo "$REPO" --json comments,reviews 2>/dev/null \
    | jq --arg since "$created" \
    '[.comments[],.reviews[] | select((.createdAt // .submittedAt) >= $since) | .body | split("\n")[0] | select(test("^VERDICT: *(PASS|FAIL)"))] | length')
  if ! is_int "$real"; then
    log "STAND-DOWN PR#$pr run=$run_id ($crit): PASS|FAIL probe failed (got '${real:-<empty>}') -- fail-closed, not posting"
    return 0
  fi
  if [ "$real" -gt 0 ]; then
    log "SKIP(post) PR#$pr run=$run_id has a real PASS|FAIL verdict in-window -- stands down"
    return 0
  fi
  # 已有任何本 run 的 INFRA（ci-error 或 watchdog）→ 站开，交给 workflow 自己的报告。
  # 匹配串以 "run=<id> " 结尾、不带 attempt（理由见头注）。
  local any_infra; any_infra=$(gha "repos/$REPO/issues/$pr/comments" --paginate 2>/dev/null \
    | jq -s --arg c1 "bb-verify:ci-error run=$run_id " --arg c2 "bb-verify:watchdog run=$run_id " \
    '[ .[][] | select((.body|contains($c1)) or (.body|contains($c2))) ] | length')
  if ! is_int "$any_infra"; then
    log "STAND-DOWN PR#$pr run=$run_id ($crit): INFRA-marker probe failed (got '${any_infra:-<empty>}') -- fail-closed, not posting"
    return 0
  fi
  if [ "$any_infra" -gt 0 ]; then
    log "SKIP(post) PR#$pr run=$run_id already has an INFRA (report/reflow owns it) -- stands down"
    return 0
  fi

  local bodyf; bodyf="$(mktmp)" || { log "WARN: mktemp failed -- skip post ($crit run=$run_id)"; return 0; }
  {
    echo "VERDICT: INFRA"
    echo ""
    echo "外部巡检 watchdog 发现基础设施异常（不是 PR 内容的验证结论）。消费方应**重发 dispatch**。"
    echo ""
    echo "- 判据：$crit"
    echo "- 细节：$detail"
    echo "- Run：$job_url (attempt ${att:-1})"
    echo "- 语义：首行 \`VERDICT: INFRA\` 与 PASS/FAIL 三处门禁正则排它；本条由 watchdog 补报，仅表示 runner/CI 侧异常。"
    echo ""
    echo "$marker"
  } > "$bodyf"

  if [ "$DRY_RUN" = "1" ]; then
    echo "----- DRY-RUN would post to PR#$pr (run=$run_id, $crit) -----"
    cat "$bodyf"
    echo "--------------------------------------------------------------"
  else
    ghp comment "$pr" --repo "$REPO" --body-file "$bodyf" \
      && log "POSTED watchdog INFRA to PR#$pr run=$run_id ($crit)" \
      || log "POST-FAILED watchdog INFRA to PR#$pr run=$run_id ($crit)"
  fi
}

# ---- 判据 1：runner offline 连续 N 周期 ----
streak=$(cat "$STREAK_FILE" 2>/dev/null); streak="${streak:-0}"
is_int "$streak" || streak=0
runners_json=$(gha "repos/$REPO/actions/runners" 2>/dev/null)
if [ -z "$runners_json" ]; then
  log "WARN: cannot read runners list (API/网络失败) -- skip offline criterion this cycle"
else
  total=$(printf '%s' "$runners_json" | jq '.total_count // 0')
  onln=$(printf '%s' "$runners_json" | jq '[.runners[] | select(.status=="online")] | length')
  if [ "${total:-0}" -gt 0 ] && [ "${onln:-0}" -eq 0 ]; then
    streak=$((streak + 1))
    log "runner offline (0/$total online) consecutive_streak=$streak (limit=$OFFLINE_STREAK_LIMIT)"
    if [ "$streak" -ge "$OFFLINE_STREAK_LIMIT" ]; then
      # 归属对象 = 最新一条仍在等 runner 的 bb-verify run：两次单值查询（in_progress 优先，
      # 其次 queued）。旧的 `status=queued,in_progress` 逗号写法恒空集是本判据的死代码根因。
      blocked=$( { runs_by_status in_progress; runs_by_status queued; } 2>/dev/null | head -1)
      if [ -n "$blocked" ]; then
        read -r bid batt bstat bcreated <<< "$blocked"
        bpr=$(resolve_pr "$bid")
        post_infra "$bpr" "$bid" "$batt" "runner-offline>=${streak}cycles" "0 runner online; a $bstat bb-verify run is unclaimed"
      else
        log "offline streak=$streak but no in-flight bb-verify run to attribute -- journal only"
      fi
    fi
  else
    [ "$streak" != "0" ] && log "runner back online ($onln/$total) -- reset streak"
    streak=0
  fi
  [ "$DRY_RUN" = "1" ] || echo "$streak" > "$STREAK_FILE"
fi

# ---- 判据 2：queued > 30min（且确实没有 run 在跑）----
now=$(now_epoch)
# 先排除「正常排队」：单 runner slot + concurrency 串行化下，一条 queued、另一条 in_progress
# 是正常现象；有 in_progress 的 bb-verify run → 整条判据 2 站开。
running=$(runs_by_status in_progress | grep -c . || true)
if is_int "$running" && [ "$running" -gt 0 ]; then
  log "criterion2 stands down: $running bb-verify run(s) in_progress -- a queued run behind them is normal single-slot serialisation, not infra failure"
else
  while read -r rid rattr rstat rcreated; do
    [ -n "$rid" ] || continue
    created_epoch=$(iso_to_epoch "$rcreated") || { log "criterion2 skip run=$rid: unparseable created_at '$rcreated'"; continue; }
    age=$(( now - created_epoch ))
    if [ "$age" -gt "$QUEUED_STALE_SECS" ]; then
      pr=$(resolve_pr "$rid")
      post_infra "$pr" "$rid" "$rattr" "queued>30min(no-run-in-progress)" \
        "bb-verify run queued for ${age}s (threshold ${QUEUED_STALE_SECS}s) while no bb-verify run is in_progress -- nothing occupies the runner slot, so this is not normal queueing"
    fi
  done < <(runs_by_status queued)
fi

# ---- 判据 3：completed/failure 但时间窗无 VERDICT ----
cutoff_iso=$(date -u -d "-${LOOKBACK_HOURS} hours" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null)
cutoff_epoch=$(iso_to_epoch "$cutoff_iso") || cutoff_epoch=""
while read -r rid rattr rconc rcreated; do
  [ -n "$rid" ] || continue
  run_epoch=$(iso_to_epoch "$rcreated") || { log "criterion3 skip run=$rid: unparseable created_at '$rcreated'"; continue; }
  if [ -n "$cutoff_epoch" ] && [ "$run_epoch" -lt "$cutoff_epoch" ]; then continue; fi
  pr=$(resolve_pr "$rid")
  [ -z "$pr" ] && { log "criterion3 run=$rid ($rconc) PR unresolvable -- journal only"; continue; }
  created="$rcreated"
  # 这一处的正则含 INFRA（判据 3 问的是“有没有留下任何结论”），与 workflow 侧四处只认
  # PASS|FAIL 刻意不对称，理由见头注。窗口字段同 (.createdAt // .submittedAt) 口径。
  has=$(ghp view "$pr" --repo "$REPO" --json comments,reviews 2>/dev/null \
    | jq --arg since "$created" \
    '[.comments[],.reviews[] | select((.createdAt // .submittedAt) >= $since) | .body | split("\n")[0] | select(test("^VERDICT: *(PASS|FAIL|INFRA)"))] | length')
  if ! is_int "$has"; then
    log "criterion3 STAND-DOWN run=$rid: verdict probe failed (got '${has:-<empty>}') -- fail-closed, skipping"
    continue
  fi
  if [ "$has" -eq 0 ]; then
    post_infra "$pr" "$rid" "$rattr" "completed-no-verdict" "bb-verify run completed conclusion=$rconc but no ^VERDICT in-window"
  fi
done < <(gha "repos/$REPO/actions/runs?status=completed&per_page=30" 2>/dev/null \
          | jq -r --arg w "$WORKFLOW_NAME" '.workflow_runs[] | select(.name==$w and (.conclusion|test("failure|cancelled|timed_out"))) | "\(.id) \(.run_attempt) \(.conclusion) \(.created_at)"')

# ---- 判据 4：fork 部署物料漂移（防“线上跑的不是本机这份判定逻辑”）----
# 只读比对 sha256。命中不贴 PR（没有可归属的 run/marker），写 journal + 置 exit 1。
# 远端 raw 走 Contents API 的 raw media type，**直接落文件**再算哈希：绝不能用
# `var=$(gh api ...)`——命令替换会剥掉结尾换行，一份以 \n 收尾的正常文件就会被算成不等
# （假漂移）。任一侧读不到都**不算**漂移（宁可漏报，也不把 API 故障报成部署事故）；
# 只有两边都读到非空内容且不等时才判漂移。
DRIFT=0
if [ ! -f "$LOCAL_CI" ]; then
  log "WARN criterion4(drift): local material $LOCAL_CI missing -- cannot compare, skipping (not treated as drift)"
else
  remote_f="$(mktmp)" || remote_f=""
  if [ -z "$remote_f" ]; then
    log "WARN criterion4(drift): mktemp failed -- cannot compare, skipping (not treated as drift)"
  else
    timeout "$GH_TIMEOUT_SECS" gh api "repos/$REPO/contents/$REMOTE_CI_PATH?ref=$REMOTE_REF" \
      -H "Accept: application/vnd.github.raw" > "$remote_f" 2>/dev/null
    if [ ! -s "$remote_f" ]; then
      log "WARN criterion4(drift): cannot read $REPO/$REMOTE_CI_PATH@$REMOTE_REF (API failure or empty) -- cannot compare, skipping (not treated as drift)"
    else
      local_sha=$(sha256sum < "$LOCAL_CI" | cut -d' ' -f1)
      remote_sha=$(sha256sum < "$remote_f" | cut -d' ' -f1)
      if [ "$local_sha" = "$remote_sha" ]; then
        log "criterion4(drift) OK: $REMOTE_CI_PATH@$REMOTE_REF 逐字节 == $LOCAL_CI (sha256 ${local_sha:0:12}…)"
      else
        DRIFT=1
        log "DRIFT: $REPO $REMOTE_CI_PATH@$REMOTE_REF sha256=${remote_sha:0:12}… != 本机 $LOCAL_CI sha256=${local_sha:0:12}…"
        log "DRIFT: 线上 workflow 不是本机这份物料（典型形态：本机新增的判定块/修复在线上不存在）。处置 = 把本机 ci/bb-verify.yml 推 fork main，再复跑本判据确认转绿。"
      fi
    fi
  fi
fi

# ---- 判据 5：runner labels 红线（防好心人给 amax 加 label 引爆 ci_repo_lock.sh）----
# 唯一合法的 self-hosted runner label 集 = self-hosted,Linux,X64,cpu-server，严格相等、多一个即
# 红线。命中不贴 PR（部署级事实，没有可归属的 run/marker），写 journal + 置 LABELS_BAD=1。
# 取不到 runners 只 WARN、不算命中（与判据④同口径：绝不把 API 故障报成部署事故，也不把「取不到」
# 臆断成「有非法 label」）。本判据只读报警，不改 runner 配置。
LABELS_BAD=0
if [ -z "$runners_json" ]; then
  log "WARN criterion5(labels): cannot read runners list (API/网络失败) -- cannot check, skipping (not treated as a labels violation)"
else
  # 每台 runner 的 label 集与规范集比对（jq sort 与元素顺序无关）；逐台流式输出不相等的机器，
  # 一行一个，列出多/少的 label。注意这里**不能**用 `[ .runners[] ... ]` 数组构造——那样整段
  # 表达式里只有字符串内的 `[...]`，外层 `[` 收不到匹配 `]`，jq 会「unexpected end of file」编译失败、
  # labels_offenders 恒空 → 红线永不触发（静默死代码）。直接 `.runners[] | ...` 流式即可。
  labels_offenders=$(printf '%s' "$runners_json" | jq -r --argjson canon "$CANON_LABELS_JSON" '
    .runners[]
    | ((.labels // []) | map(.name) | sort) as $got
    | ($canon | sort) as $want
    | select($got != $want)
    | "\(.name): got=[\($got|join(","))] extra=[\(($got - $want)|join(","))] missing=[\(($want - $got)|join(","))]"' )
  if [ -n "$labels_offenders" ]; then
    LABELS_BAD=1
    while IFS= read -r off; do
      [ -n "$off" ] || continue
      log "LABELS REDLINE: $off —— self-hosted runner 的 label 集必须严格 == $(printf '%s' "$CANON_LABELS_JSON" | jq -rc 'sort|join(",")')"
    done <<< "$labels_offenders"
    # 专门点名 `check`：它是上游 check.yaml/regression.yml 的 runs-on label，amax 一旦带上就会认领
    # 那些 job 的第一步 ci_repo_lock.sh prepare（repo_reset 对主仓+子模块 git clean -ffd + reset
    # --hard），摧毁持久化热树的全部增量产物，且两把锁互不互斥、并发会同时动同一棵树。
    check_hit=$(printf '%s' "$runners_json" \
      | jq -r '[.runners[] | select(((.labels // []) | map(.name)) | index("check")) | .name] | join(",")')
    if [ -n "$check_hit" ]; then
      log "LABELS REDLINE: runner [$check_hit] 带了上游用的 \`check\` label —— 它会认领 check.yaml/regression.yml 的 job，其 ci_repo_lock.sh prepare 将摧毁持久化热树。处置：在本机 runner 机器上撤下该 label（重跑 config.sh 只带 cpu-server，或按 runner-setup.md §4），**不要**在本脚本里动 runner。"
    fi
    log "LABELS REDLINE: 部署级事实无 run 可归属，不贴 PR；处置 = 按 runner-setup.md §4 修正 label 集后复跑本判据确认转绿。"
  else
    log "criterion5(labels) OK: $(printf '%s' "$runners_json" | jq -r '.runners|length') runner 台的 label 集均严格 == $(printf '%s' "$CANON_LABELS_JSON" | jq -rc 'sort|join(",")')"
  fi
fi

# ---- 代理可达性探测（独立诊断，不影响 API 调用）----
PX="${HTTPS_PROXY:-${https_proxy:-}}"
if [ -n "$PX" ]; then
  pxcode=$(curl -sS -x "$PX" -o /dev/null -w '%{http_code}' --max-time 12 https://api.github.com 2>/dev/null)
  log "proxy-reachability: -x $PX https://api.github.com -> HTTP ${pxcode:-fail}"
else
  log "proxy-reachability: HTTPS_PROXY unset in this context (API works via direct route)"
fi

# 部署级红线（④漂移 / ⑤labels）任一命中即 exit 1，供 journal 与（去掉 SuccessExitStatus 后的）unit 观察。
RC=0
[ "$DRIFT" = 1 ] && RC=1
[ "$LABELS_BAD" = 1 ] && RC=1
log "watchdog cycle done (dry_run=$DRY_RUN repo=$REPO drift=$DRIFT labels_bad=$LABELS_BAD rc=$RC)"
exit "$RC"
