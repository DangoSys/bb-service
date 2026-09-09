/**
 * `buckyball_chip_audit` performs the read-only final acceptance check over
 * one chip at `examples/chips/<chip>/`. Every check yields `{ id, pass,
 * detail }`; the overall result is ACCEPT only when all checks pass. The
 * checked contracts are the structural ones the build pipeline hard-requires:
 *
 * - `configs/chip.toml` is the chip manifest (`[designs]` + `[sims]`);
 * - the `[designs]` include chain resolves: design TOML, every tile TOML,
 *   every core include, and the materialized tile count equals
 *   `[top] nTiles`;
 * - `[sims]` carries the scala config classes the config pipeline reads out
 *   by name, so the `verilator` and `p2e` keys must both be present and
 *   non-empty;
 * - each referenced core ships `configs/default.toml` plus a balldomain
 *   registry (an empty registry, as in rocket-only cores, is legal), with
 *   the row keys the derivation requires;
 * - each referenced core ships the fixed-name `compiler/` package — the
 *   workload build targets that path;
 * - `arch/src/main/scala/CustomConfigs.scala` wires `WithBuckyballTiles` to a
 *   generated config artifact of the chip under audit: every referenced path
 *   must live under `examples/chips/<chip>/`.
 *
 * With an explicit `capacity` argument (the evidence manifest's `capacity:`
 * blocks — the region shapes are design claims, not tree facts), the
 * `core-capacity-fit` check re-computes the stage-0 single-core capacity gate
 * against the tree's own `[bank]` geometry. Formulas and their derivation are
 * stage-0 domain knowledge (see the chip-design-guide skill): row bytes =
 * width/8, D1 single region fits (`lines <= cols * entries`), D2 encodable
 * columns (1..32), D3 private-pool peak slots (`Σ concurrent·cols <= num`),
 * D5 shared-pool re-judgement against `bankNum × nCores` slots when every
 * hosting tile's `[sharedMem] enable = true`.
 *
 * There is exactly one audit mode and every problem fails the report: the
 * audit is the acceptance gate for NEW chips, and any reference chip with
 * real defects honestly reports REQUIRES FIX. The gate covers the structure
 * above; batch-list stem coverage (`ctest` / `mlirtest` vs the manifest),
 * `search_path`, the verilator/p2e copies and the binding write-set are not
 * judged here and stay a manual self-check (per the skill's checklists), with
 * CI verification as the backstop.
 * @module dsh-chip-designer/tools/chip-audit
 */

import { join, relative, resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isDirectory, isFile, isSafeSegmentName, readTextFile, resolveWithin } from './fs-util.ts'
import { parseToml, tomlArray, tomlNumber, tomlString, tomlTable, type TomlTable } from './toml-mini.ts'
import { parseBalldomainRegistry, parseBankGeometry, type BankGeometry, type BallEntry } from './core-ball-index.ts'
import { walkDesignChain } from './design-chain.ts'

/** Plugin config slice this tool needs. */
interface ChipAuditConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** One audit check outcome. */
interface AuditCheck {
  id: string
  pass: boolean
  detail: string
}

/**
 * One declared capacity-fit region (the PR evidence manifest's `capacity:`
 * block, handed over as data). The region is one live tensor of the model as
 * the design tiles it; `elements` × `elemBytes` is its byte footprint,
 * `cols` is the row-group count the design allocates for it (the mset column
 * dimension = the number of physical banks the region spans), and
 * `concurrent` is the number of simultaneously live copies of that tiling
 * (default 1). D5 spillover is expressed by `sharedPool: true`, which is only
 * admissible when the hosting tile's `[sharedMem] enable = true`; it moves the
 * region onto the shared pool's WIDER slot set (`bankNum × nCores` banks), it
 * does not deepen the per-slot row count (every shared bank is the same
 * `SramBank` with `bankEntries` rows).
 */
export interface CapacityRegion {
  /** Region / tensor name (identifies the row in the report). */
  region: string
  /** Element count of the region. */
  elements: number
  /** Element size in bytes. */
  elemBytes: number
  /** Physical banks (mset columns) the region spans. */
  cols: number
  /** Simultaneously live copies at the peak (default 1). */
  concurrent?: number
  /** Claimed to spill into the tile's shared pool (D5). */
  sharedPool?: boolean
  /**
   * Explicit reasoned exclusion of this region (the manifest writes it inline
   * on the region line as `[exclude="<理由>"]`): the region is not judged, but
   * the reason must be non-empty (validated at the argument boundary — an
   * empty reason is a caller bug) and is echoed in the report. A block whose
   * every region is excluded judged nothing at all and fails.
   */
  exclude?: string
}

/** One `capacity:` block of the manifest: one core, its regions, its peak. */
export interface CapacityBlock {
  /** Core package (`examples/cores/<core>`) whose private pool is judged. */
  core: string
  /** Peak number of simultaneously live bank spans (`Σ concurrent·cols`). */
  peakBanks: number
  /** Regions of the declared tiling. */
  regions: CapacityRegion[]
}

/** Full audit report returned as the tool's canonical JSON value. */
interface ChipAuditReport {
  chip: string
  /** Chip directory relative to the repository root (when it exists). */
  dir?: string
  result: 'ACCEPT' | 'REQUIRES FIX'
  checks: AuditCheck[]
}

/**
 * Parse TOML text into a table, reporting a syntax failure as data instead of
 * throwing: `{ ok: true, table }` or `{ ok: false, error }`. Audit semantics:
 * a malformed tree file is a check failure, not an escape.
 */
function tryParseToml(text: string): { ok: true; table: TomlTable } | { ok: false; error: string } {
  try {
    return { ok: true, table: parseToml(text) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * One core the design chain references, seen through the two names the build
 * gives it: `pkg` is the `examples/cores/<pkg>/` directory (whose configs and
 * balldomain registry are read), `target` is the compiler target name the
 * workload binaries are stamped with — the `[[cores]] name` role when the tile
 * declares one, else the package (mirrors the derivation's target-name rule).
 * Two packages used under different roles are two targets; the same role
 * reused across tiles is one.
 */
interface CoreTarget {
  pkg: string
  target: string
}

/**
 * Walk the `[designs]` include chain of one chip, appending every problem to
 * `problems` and every successfully resolved core to `coreTargets`
 * (first-appearance order, existing files only). Policy wrapper over the
 * shared `walkDesignChain` (design-chain.ts): the traversal reports structural
 * defects; the audit records them and derives the audit-only findings — a
 * missing `[top] nTiles`, the nTiles-vs-materialized-count mismatch (only
 * while every declared entry materialized), a core include that is not an
 * existing file, a core include outside `examples/cores/<pkg>/configs/`, and
 * a chain that resolves no core package. chip-index.ts throws on the same
 * defects instead (its own policy); the walk semantics live in one place.
 */
async function auditDesignChain(
  repo: string,
  chipDir: string,
  include: string,
  problems: string[],
  coreTargets: CoreTarget[],
): Promise<{ nTiles?: number; expandedTileCount: number; tilePaths: string[] }> {
  const walk = await walkDesignChain(repo, chipDir, include, problem => {
    problems.push(problem)
  })
  // The design file parsed when the walk carries its path; only then can
  // [top] nTiles and the materialized count be judged.
  if (walk.path !== undefined) {
    if (walk.nTiles === undefined) problems.push('design has no [top] nTiles')
    if (walk.expansionComplete && walk.nTiles !== undefined && walk.nTiles !== walk.expandedTileCount) {
      problems.push(
        `[top] nTiles = ${walk.nTiles} but the design materializes ${walk.expandedTileCount}` +
          ` tile(s) (the config pipeline hard-checks nTiles == materialized count)`,
      )
    }
  }
  for (const tile of walk.tiles) {
    for (const core of tile.cores) {
      if (!core.exists) {
        problems.push(`${tile.path}: core include ${core.include} does not exist`)
      } else if (core.pkg === undefined) {
        problems.push(`${tile.path}: core include ${core.include} is not under examples/cores/<pkg>/configs/`)
      } else {
        const target: CoreTarget = { pkg: core.pkg, target: core.name ?? core.pkg }
        if (!coreTargets.some(known => known.pkg === target.pkg && known.target === target.target)) {
          coreTargets.push(target)
        }
      }
    }
  }
  if (coreTargets.length === 0 && problems.length === 0) {
    problems.push(
      'design chain resolves no examples/cores/<pkg>/configs include (the pipeline requires at least one core)',
    )
  }
  return {
    nTiles: walk.nTiles,
    expandedTileCount: walk.expandedTileCount,
    tilePaths: walk.tiles.map(tile => tile.path),
  }
}

/** `[sims]` keys the config pipeline reads out unconditionally. */
const REQUIRED_SIM_KEYS = ['verilator', 'p2e'] as const

/**
 * Read one referenced core's `[bank]` geometry through the same two steps the
 * build takes: the core's aggregate `configs/default.toml` declares the
 * memdomain reference (`configs/memdomains/default.toml` when it declares
 * none), and that TOML's `[bank]` table carries `num`/`width`/`entries`.
 */
async function readCoreBank(
  repo: string,
  pkg: string,
): Promise<{ memdomainRel: string; bank: BankGeometry } | { problem: string }> {
  const coreConfigsDir = join(repo, 'examples/cores', pkg, 'configs')
  const defaultPath = join(coreConfigsDir, 'default.toml')
  const defaultText = await readTextFile(defaultPath)
  if (defaultText === undefined) {
    return { problem: `core "${pkg}": missing ${relative(repo, defaultPath)}` }
  }
  const parsed = tryParseToml(defaultText)
  if (!parsed.ok) {
    return { problem: `core "${pkg}": ${relative(repo, defaultPath)} parse error (${parsed.error})` }
  }
  const declared = tomlString(parsed.table['memdomain'])
  let memPath: string
  try {
    memPath =
      declared === undefined
        ? join(coreConfigsDir, 'memdomains/default.toml')
        : resolveWithin(repo, resolve(coreConfigsDir, declared), `core "${pkg}" memdomain reference`)
  } catch (error) {
    return {
      problem:
        `core "${pkg}": memdomain reference "${declared}" escapes the repository:` +
        ` ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  const memdomainRel = relative(repo, memPath)
  const memText = await readTextFile(memPath)
  if (memText === undefined) {
    return { problem: `core "${pkg}": memdomain ${memdomainRel} does not exist` }
  }
  const memParsed = tryParseToml(memText)
  if (!memParsed.ok) {
    return { problem: `core "${pkg}": memdomain ${memdomainRel} parse error (${memParsed.error})` }
  }
  try {
    return { memdomainRel, bank: parseBankGeometry(memParsed.table, memdomainRel) }
  } catch (error) {
    return { problem: `core "${pkg}": ${error instanceof Error ? error.message : String(error)}` }
  }
}

/**
 * One tile file read for the D5 spillover judgement.
 *
 * `coreCount` is the tile's own core count (`[[cores]]` rows, or
 * `[coreTemplate] count`) — the `nCores` the shared pool is sized by
 * (`bankNum × nCores` shared banks). `pkgs` is the core packages the tile
 * references, so a capacity block is judged against the tiles that actually
 * host its core.
 */
interface TileSharedInfo {
  /** Tile file path relative to the repository root. */
  path: string
  /** `true` when `[sharedMem] enable = true` is written literally. */
  enable: boolean
  /** `[sharedMem] entries` as declared (reported, never used as a depth bound). */
  entries?: number
  /** Cores instantiated by this tile (the shared pool's `nCores`). */
  coreCount: number
  /** Core packages (`examples/cores/<pkg>`) this tile includes. */
  pkgs: string[]
  /** Parse/read problem; the tile is then reported and skipped. */
  problem?: string
}

/** Core package of an include path (`.../cores/<pkg>/configs/...`). */
function corePackageOf(rel: string): string | undefined {
  const parts = rel.split('/')
  const index = parts.indexOf('cores')
  return index >= 0 && index + 1 < parts.length ? parts[index + 1] : undefined
}

/**
 * Read one tile file's `[sharedMem]` table plus the two shape facts the shared
 * pool is sized from: its core count and the core packages it hosts.
 */
async function readTileSharedMem(repo: string, rel: string): Promise<TileSharedInfo> {
  const info: TileSharedInfo = { path: rel, enable: false, coreCount: 0, pkgs: [] }
  const text = await readTextFile(join(repo, rel))
  if (text === undefined) {
    info.problem = `${rel} does not exist`
    return info
  }
  const parsed = tryParseToml(text)
  if (!parsed.ok) {
    info.problem = `${rel} parse error (${parsed.error})`
    return info
  }
  const rows = tomlArray(parsed.table['cores']) ?? []
  for (const row of rows) {
    const core = tomlTable(row)
    if (core === undefined) continue
    info.coreCount += 1
    const include = tomlString(core['include'])
    const pkg = include === undefined ? undefined : corePackageOf(include.replace(/^[./]+/, ''))
    if (pkg !== undefined && !info.pkgs.includes(pkg)) info.pkgs.push(pkg)
  }
  const template = tomlTable(parsed.table['coreTemplate'])
  if (template !== undefined) {
    const count = tomlNumber(template['count'])
    if (count !== undefined && count > 0) info.coreCount += Math.trunc(count)
    const include = tomlString(template['include'])
    const pkg = include === undefined ? undefined : corePackageOf(include.replace(/^[./]+/, ''))
    if (pkg !== undefined && !info.pkgs.includes(pkg)) info.pkgs.push(pkg)
  }
  const shared = tomlTable(parsed.table['sharedMem'])
  if (shared !== undefined) {
    info.enable = shared['enable'] === true
    info.entries = tomlNumber(shared['entries'])
  }
  return info
}

/**
 * Check (g) `core-capacity-fit`: the stage-0 single-core capacity gate, run
 * against the facts the build itself derives. Activated ONLY when the PR
 * evidence manifest declares a `capacity:` block (passed in as `capacity`),
 * because the region shapes are design claims, not tree facts.
 *
 * Judged, per region: D1 single region fits (`lines = ceil(elements·elemBytes
 * / rowB)` must be `<= cols·entries`), D2 encodable columns (`1 <= cols <= 32`;
 * `cols = 0` is the rejected "whole pool" shorthand), spillover admissible
 * only while every hosting tile's `[sharedMem] enable = true` and then
 * re-judged against `bankNum × nCores` slots (the shared pool is WIDER in
 * slots, never deeper: every shared bank still has `bankEntries` rows, so D1
 * keeps its `lines <= cols·entries` bound and `[sharedMem] entries` is NOT a
 * per-slot depth); D3 private `Σ concurrent·cols <= num`, D5 shared
 * `Σ concurrent·cols <= bankNum × nCores` per hosting tile.
 *
 * The tile source is ONLY the design chain's own resolution (each
 * `[[tiles]] include` / `[tileTemplate] include`) — a directory scan of
 * `configs/designs/tiles/` is deliberately not used: that directory carries
 * the whole topology family of the chip, and an unrelated sibling tile must
 * never vouch for the design's actual choice. When the chain resolved no tile
 * and a region claims spillover, the claim cannot be located and the region is
 * judged against the private pool with the fact reported.
 *
 * The failure report is the graceful-exit shape the playbook prescribes:
 * requirement vs bound, the sharding parameters already tried, and the
 * conclusion — never a silently relaxed bound.
 */
async function auditCoreCapacityFit(
  repo: string,
  blocks: CapacityBlock[],
  chainTilePaths: string[],
): Promise<AuditCheck> {
  const id = 'core-capacity-fit'
  const problems: string[] = []
  const notes: string[] = []
  const tileInfos: TileSharedInfo[] = []
  for (const rel of chainTilePaths) {
    const info = await readTileSharedMem(repo, rel)
    if (info.problem !== undefined) problems.push(`D5 tile ${info.problem}`)
    else tileInfos.push(info)
  }

  for (const block of blocks) {
    const read = await readCoreBank(repo, block.core)
    if ('problem' in read) {
      problems.push(read.problem)
      continue
    }
    const { bank } = read
    const rowB = bank.width / 8
    const bankBytes = bank.entries * rowB
    const poolBytes = bank.num * bankBytes
    // Tiles that host this block's core.
    const hosts = tileInfos.filter(tile => tile.pkgs.includes(block.core))
    let claimedBanks = 0
    let privateBanks = 0
    let spilledBanks = 0
    let judgedCount = 0
    const spillTiles = new Set<TileSharedInfo>()
    for (const region of block.regions) {
      const label = `${block.core}/${region.region}`
      if (region.exclude !== undefined) {
        notes.push(`${label}: 排除 — ${region.exclude.trim()}`)
        continue
      }
      judgedCount += 1
      const concurrent = region.concurrent ?? 1
      const bytes = region.elements * region.elemBytes
      const lines = Math.ceil(bytes / rowB)
      // D5: the region is charged to the tile's shared pool instead of the
      // core-private one, and the shared pool is a WIDER bank set
      // (`bankNum × nCores` banks), not a deeper one — every shared bank is
      // the same `SramBank` with `bankEntries` rows. The claim is only
      // admissible while every hosting tile writes `[sharedMem] enable = true`.
      let spillsTo: TileSharedInfo[] | undefined
      if (region.sharedPool === true) {
        if (hosts.length === 0) {
          problems.push(
            `${label}: 声明外溢共享池，但设计链解析出的 tile 中没有一个承载 core "${block.core}"` +
              `（或链上没有任何 tile）——D5 复判无承载 tile 依据，该 region 按单核私有池判定`,
          )
        } else {
          const blocked = hosts.filter(tile => !tile.enable)
          if (blocked.length === 0) {
            spillsTo = hosts
            for (const tile of hosts) {
              spillTiles.add(tile)
              notes.push(
                `${label}: D5 复判 @${tile.path}（tile coreCount=${tile.coreCount}，` +
                  `[sharedMem] entries=${tile.entries ?? '<missing>'} 只作申报值记录、不作每槽深度）：` +
                  `共享池槽位=${bank.num}×${tile.coreCount}=${bank.num * tile.coreCount}，每槽深=${bank.entries}（与私有池同）`,
              )
            }
          } else {
            for (const tile of blocked) {
              problems.push(
                `${label}: 声明外溢共享池，但承载该 core 的 tile ${tile.path} 的 [sharedMem]` +
                  ` enable 不为 true（多 tile 设计必须每个承载 tile 都开，兄弟 tile 开了不算）` +
                  `——D5 在该 tile 不可用，该 region 按单核私有池判定`,
              )
            }
          }
        }
      }
      if (region.cols < 1 || region.cols > 32) {
        problems.push(
          `${label}: D2 编码不可行 cols=${region.cols}` +
            `（要求 1≤cols≤32；cols=0 的「整池」简写本闸按不可行判，请写实际列数）`,
        )
      }
      // D1 against the per-slot depth — identical bound for both pools, because
      // a spilled region still lands on `SramBank`s of `bankEntries` rows.
      if (lines > region.cols * bank.entries) {
        problems.push(
          `${label}: D1 单区放不下 需求 lines=${lines} rows` +
            `（=${bytes}B ÷ rowB=${rowB}B） > 上界 ${region.cols * bank.entries} rows` +
            `（=${region.cols} cols × entries=${bank.entries}）` +
            `；已试 cols=${region.cols}, concurrent=${concurrent}；` +
            `${spillsTo === undefined ? `单核池=${bank.num} banks × ${bankBytes}B = ${poolBytes}B` : '共享池每槽深与私有池同为 bankEntries，外溢不解深度维'}` +
            `——该模型无法在单核完成设计适配`,
        )
      }
      claimedBanks += concurrent * region.cols
      if (spillsTo === undefined) privateBanks += concurrent * region.cols
      else spilledBanks += concurrent * region.cols
    }
    // A block whose every region was excluded judged nothing at all. That is
    // not a pass — it is the exclusion lane swallowing the check.
    if (judgedCount === 0) {
      problems.push(
        block.regions.length === 0
          ? `core "${block.core}": capacity 块没有声明任何 region——该块未判任何东西（空块不是通过）`
          : `core "${block.core}": 本块 ${block.regions.length} 个 region 全部被排除` +
              `——该块未判任何东西（全排除不等于通过）`,
      )
    }
    // The manifest's declared peak and the arithmetic must agree: a block that
    // claims a smaller peak than its own regions add up to is a manifest
    // defect, not a pass.
    if (block.peakBanks !== claimedBanks) {
      problems.push(
        `core "${block.core}": capacity 块声明 peakBanks=${block.peakBanks}` +
          ` 与 Σ(concurrent×cols)=${claimedBanks} 不符（region 排除项不计入）`,
      )
    }
    if (judgedCount > 0) {
      if (privateBanks > bank.num) {
        problems.push(
          `core "${block.core}": D3 私有槽位超限 需求 Σ(concurrent×cols)=${privateBanks}` +
            ` > 上界 num=${bank.num}（[bank] of ${read.memdomainRel}，core 级私有、不并池）` +
            `——该模型无法在单核完成设计适配`,
        )
      } else {
        notes.push(`core "${block.core}": D3 私有 Σ(concurrent×cols)=${privateBanks} ≤ num=${bank.num}`)
      }
      // D3 against each hosting tile's shared pool: the shared banks built are
      // `bankNum × nCores`, so a tile with one core has no wider shared pool
      // than the private one.
      if (spilledBanks > 0) {
        for (const tile of spillTiles) {
          const slots = bank.num * tile.coreCount
          if (spilledBanks > slots) {
            problems.push(
              `core "${block.core}": D5 共享槽位超限 需求 Σ(concurrent×cols)=${spilledBanks}` +
                ` > 上界 bankNum×nCores=${bank.num}×${tile.coreCount}=${slots}（${tile.path}）` +
                `——外溢只能换更宽的槽集合、换不来更深的槽`,
            )
          } else {
            notes.push(
              `core "${block.core}": D5 共享 Σ(concurrent×cols)=${spilledBanks} ≤ ${bank.num}×${tile.coreCount}=${slots}（${tile.path}）`,
            )
          }
        }
      }
    }
    notes.push(
      `core "${block.core}": [bank] num=${bank.num} width=${bank.width}` +
        ` entries=${bank.entries} → rowB=${rowB}B bank=${bankBytes}B pool=${poolBytes}B`,
    )
  }
  return problems.length === 0
    ? { id, pass: true, detail: notes.join('; ') }
    : { id, pass: false, detail: [...problems, ...notes].join('; ') }
}

/**
 * Check (c): `[sims]` declares a non-empty scala config class under every key
 * the config pipeline reads out by name — a missing or empty entry there
 * breaks the sim build.
 */
function auditSims(chipToml: TomlTable): AuditCheck {
  const sims = tomlTable(chipToml['sims'])
  if (sims === undefined) {
    return {
      id: 'sims',
      pass: false,
      detail: 'configs/chip.toml has no [sims] table (the pipeline reads sims["verilator"] and sims["p2e"] by name)',
    }
  }
  const problems: string[] = []
  for (const key of REQUIRED_SIM_KEYS) {
    const value = sims[key]
    const config = tomlString(value)
    if (value === undefined) {
      problems.push(`[sims] has no "${key}" key (the pipeline reads sims["${key}"])`)
    } else if (config === undefined || config === '') {
      problems.push(`[sims] ${key} is not a non-empty string (got ${JSON.stringify(value)})`)
    }
  }
  return problems.length === 0
    ? {
        id: 'sims',
        pass: true,
        detail: `[sims] ${REQUIRED_SIM_KEYS.map(key => `${key} = ${String(sims[key])}`).join(', ')}`,
      }
    : { id: 'sims', pass: false, detail: problems.join('; ') }
}

/**
 * Check (d): every core referenced by the design chain ships a parseable
 * `configs/default.toml` and balldomain registry. The registry is the file
 * referenced by the `balldomain` key, or `configs/balldomains/default.toml`
 * when the core declares none (the derivation's default base dir); an empty
 * registry (ballNum = 0, rocket-only cores) is legal. Row content is validated
 * by the shared `parseBalldomainRegistry` reader (chip-audit and
 * core-ball-index parse the same on-disk format), so a mappings row missing
 * ballId/ballName/ballClass or a ballISA row missing mnemonic/funct7 or its
 * ball fails this check.
 */
async function auditCoreConfigs(repo: string, coreTargets: CoreTarget[]): Promise<AuditCheck> {
  if (coreTargets.length === 0) {
    return { id: 'core-configs', pass: false, detail: 'the design chain resolves no cores (see design-chain)' }
  }
  const problems: string[] = []
  const notes: string[] = []
  for (const { pkg } of coreTargets) {
    const read = await readCoreRegistry(repo, pkg)
    if ('problem' in read) {
      problems.push(read.problem)
      continue
    }
    const isaRows = read.balls.reduce((count, ball) => count + ball.isa.length, 0)
    notes.push(
      `core "${pkg}": configs/default.toml + ${read.registryRel}` +
        ` (ballNum=${read.ballNum ?? '<missing>'}, ${read.balls.length} mapping(s),` +
        ` ${isaRows} ISA row(s)) parse`,
    )
  }
  return problems.length === 0
    ? { id: 'core-configs', pass: true, detail: notes.join('; ') }
    : { id: 'core-configs', pass: false, detail: problems.join('; ') }
}

/**
 * Read and parse one referenced core's balldomain registry: its aggregate
 * `configs/default.toml`, the registry file that file declares through
 * `balldomain` (or `configs/balldomains/default.toml` when none is declared —
 * the default base dir of the config derivation), and the validated ball rows.
 * One `{ problem }` string per failure mode, already prefixed with the core
 * name, so every caller reports the same defect the same way.
 */
async function readCoreRegistry(
  repo: string,
  pkg: string,
): Promise<{ registryRel: string; ballNum?: number; balls: BallEntry[] } | { problem: string }> {
  const coreDir = join(repo, 'examples/cores', pkg)
  if (!(await isDirectory(coreDir))) {
    return { problem: `core "${pkg}": directory ${relative(repo, coreDir)} does not exist` }
  }
  const coreConfigsDir = join(coreDir, 'configs')
  const defaultPath = join(coreConfigsDir, 'default.toml')
  const defaultText = await readTextFile(defaultPath)
  if (defaultText === undefined) {
    return { problem: `core "${pkg}": missing ${relative(repo, defaultPath)}` }
  }
  const parsed = tryParseToml(defaultText)
  if (!parsed.ok) {
    return { problem: `core "${pkg}": ${relative(repo, defaultPath)} parse error (${parsed.error})` }
  }
  const declared = tomlString(parsed.table['balldomain'])
  let registryPath: string
  try {
    registryPath =
      declared === undefined
        ? join(coreConfigsDir, 'balldomains/default.toml')
        : resolveWithin(repo, resolve(coreConfigsDir, declared), `core "${pkg}" balldomain reference`)
  } catch (error) {
    return {
      problem:
        `core "${pkg}": balldomain reference "${declared}" escapes the repository:` +
        ` ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  const registryRel = relative(repo, registryPath)
  const registryText = await readTextFile(registryPath)
  if (registryText === undefined) {
    return { problem: `core "${pkg}": balldomain registry ${registryRel} does not exist` }
  }
  const registryParsed = tryParseToml(registryText)
  if (!registryParsed.ok) {
    return { problem: `core "${pkg}": registry ${registryRel} parse error (${registryParsed.error})` }
  }
  try {
    const registry = parseBalldomainRegistry(registryParsed.table, registryRel)
    return { registryRel, ballNum: registry.ballNum, balls: registry.balls }
  } catch (error) {
    return { problem: `core "${pkg}": ${error instanceof Error ? error.message : String(error)}` }
  }
}

/**
 * Check (e): every referenced core ships the fixed-name `compiler/` package
 * with a `CMakeLists.txt` — the workload build targets that path. A missing
 * core directory or a core without a compiler package fails.
 */
async function auditCoreCompiler(repo: string, coreTargets: CoreTarget[]): Promise<AuditCheck> {
  if (coreTargets.length === 0) {
    return { id: 'core-compiler', pass: false, detail: 'the design chain resolves no cores (see design-chain)' }
  }
  const problems: string[] = []
  for (const { pkg } of coreTargets) {
    const coreDir = join(repo, 'examples/cores', pkg)
    if (!(await isDirectory(coreDir))) {
      problems.push(`core "${pkg}": directory ${relative(repo, coreDir)} does not exist`)
      continue
    }
    const cmakePath = join(coreDir, 'compiler/CMakeLists.txt')
    if (!(await isFile(cmakePath))) {
      problems.push(
        `core "${pkg}": missing ${relative(repo, cmakePath)} (the workload build targets the fixed compiler/ package)`,
      )
    }
  }
  return problems.length === 0
    ? {
        id: 'core-compiler',
        pass: true,
        detail: `all referenced cores (${coreTargets.map(core => core.pkg).join(', ')}) ship compiler/CMakeLists.txt`,
      }
    : { id: 'core-compiler', pass: false, detail: problems.join('; ') }
}

/**
 * Check (f): CustomConfigs.scala wires `WithBuckyballTiles` to a generated
 * config artifact of the chip under audit. Every `WithBuckyballTiles("<path>")`
 * argument is read as a full string literal — matching a bare substring would
 * let a comment, or a copied-over reference to another chip's artifact, pass —
 * and must live under `examples/chips/<chip>/` once the leading `../` the scala
 * sources write is dropped.
 */
async function auditCustomConfigs(repo: string, chip: string, chipDir: string): Promise<AuditCheck> {
  const scalaPath = join(chipDir, 'arch/src/main/scala/CustomConfigs.scala')
  const scalaRel = relative(repo, scalaPath)
  const text = await readTextFile(scalaPath)
  if (text === undefined) {
    return { id: 'custom-configs-scala', pass: false, detail: `missing ${scalaRel}` }
  }
  const paths: string[] = []
  for (const wiring of text.matchAll(/WithBuckyballTiles\s*\(\s*"([^"]+)"/g)) paths.push(wiring[1])
  if (paths.length === 0) {
    return {
      id: 'custom-configs-scala',
      pass: false,
      detail: `${scalaRel} wires no WithBuckyballTiles("<path>") config artifact`,
    }
  }
  const ownPrefix = `examples/chips/${chip}/`
  const foreign = paths.filter(path => !path.replace(/^(?:\.\.\/)+/, '').startsWith(ownPrefix))
  return foreign.length === 0
    ? {
        id: 'custom-configs-scala',
        pass: true,
        detail: `${scalaRel} wires ${paths.length} WithBuckyballTiles artifact(s) under ${ownPrefix}: ${paths.join(', ')}`,
      }
    : {
        id: 'custom-configs-scala',
        pass: false,
        detail: `${scalaRel} wires WithBuckyballTiles outside ${ownPrefix} (foreign config artifact, copied over from another chip?): ${foreign.join(', ')}`,
      }
}

/** Run all checks for one chip; missing pieces surface as failed checks, not throws. */
async function runAudit(repo: string, chip: string, capacity: CapacityBlock[]): Promise<ChipAuditReport> {
  const chipDir = resolveWithin(repo, join('examples/chips', chip), 'chip')
  const checks: AuditCheck[] = []
  const report: ChipAuditReport = { chip, result: 'REQUIRES FIX', checks }
  if (!(await isDirectory(chipDir))) {
    report.checks.push({
      id: 'chip-toml',
      pass: false,
      detail: `missing chip directory ${relative(repo, chipDir)}`,
    })
    return report
  }
  report.dir = relative(repo, chipDir)

  // (a) configs/chip.toml exists and parses.
  const chipTomlPath = join(chipDir, 'configs/chip.toml')
  const chipTomlText = await readTextFile(chipTomlPath)
  let chipToml: TomlTable | undefined
  if (chipTomlText === undefined) {
    checks.push({ id: 'chip-toml', pass: false, detail: `missing ${relative(repo, chipTomlPath)}` })
  } else {
    const parsed = tryParseToml(chipTomlText)
    if (!parsed.ok) {
      checks.push({
        id: 'chip-toml',
        pass: false,
        detail: `${relative(repo, chipTomlPath)} parse error (${parsed.error})`,
      })
    } else {
      chipToml = parsed.table
      checks.push({ id: 'chip-toml', pass: true, detail: `${relative(repo, chipTomlPath)} exists and parses` })
    }
  }

  // (b) [designs] include chain: nTiles, expanded tile count, includes, cores.
  const designsInclude = chipToml === undefined ? undefined : tomlString(tomlTable(chipToml['designs'])?.['include'])
  const coreTargets: CoreTarget[] = []
  // Tile files the chain resolved (deduplicated, first-appearance order): the
  // ONLY legitimate source of `[sharedMem]` facts for `core-capacity-fit`.
  const chainTilePaths: string[] = []
  if (chipToml === undefined) {
    checks.push({ id: 'design-chain', pass: false, detail: 'configs/chip.toml missing or unparseable (see chip-toml)' })
  } else if (designsInclude === undefined) {
    checks.push({ id: 'design-chain', pass: false, detail: 'configs/chip.toml has no [designs] include key' })
  } else {
    const chainProblems: string[] = []
    const walked = await auditDesignChain(repo, chipDir, designsInclude, chainProblems, coreTargets)
    for (const rel of walked.tilePaths) if (!chainTilePaths.includes(rel)) chainTilePaths.push(rel)
    checks.push(
      chainProblems.length === 0
        ? {
            id: 'design-chain',
            pass: true,
            detail:
              `${designsInclude}: nTiles=${walked.nTiles ?? '<missing>'}, ` +
              `${walked.expandedTileCount} tile(s) materialized, cores [${coreTargets.map(core => core.target).join(', ')}]`,
          }
        : { id: 'design-chain', pass: false, detail: chainProblems.join('; ') },
    )
  }

  // (c) [sims] declares the config classes the pipeline reads out by name.
  if (chipToml === undefined) {
    checks.push({ id: 'sims', pass: false, detail: 'configs/chip.toml missing or unparseable (see chip-toml)' })
  } else {
    checks.push(auditSims(chipToml))
  }

  // (d) Referenced cores' aggregate config + balldomain registry parse.
  checks.push(await auditCoreConfigs(repo, coreTargets))

  // (e) Referenced cores' compiler package.
  checks.push(await auditCoreCompiler(repo, coreTargets))

  // (f) CustomConfigs.scala wires this chip's generated config into the build.
  checks.push(await auditCustomConfigs(repo, chip, chipDir))

  // (g) Single-core capacity fit: only with a declared capacity block, because
  // the region shapes are design claims the tree cannot supply.
  if (capacity.length > 0) {
    checks.push(await auditCoreCapacityFit(repo, capacity, chainTilePaths))
  }

  report.result = checks.every(check => check.pass) ? 'ACCEPT' : 'REQUIRES FIX'
  return report
}

/**
 * throw-don't-guess validation of the `capacity` argument: an array of blocks,
 * each `{core, peakBanks, regions[]}` with numeric region shapes and a
 * non-empty `exclude` reason when one is given. Anything else is a caller bug —
 * a silently mis-typed capacity claim would make the capacity gate judge
 * nothing, and an empty exclusion reason is a silent exclusion.
 */
function validateCapacityArgument(capacity: unknown): CapacityBlock[] {
  const fail = (extra?: string) => {
    throw new Error(
      'buckyball_chip_audit: capacity must be an array of' +
        ' {core, peakBanks, regions: [{region, elements, elemBytes, cols, concurrent?, sharedPool?, exclude?}]}' +
        ` blocks, got: ${JSON.stringify(capacity)}${extra === undefined ? '' : ` — ${extra}`}`,
    )
  }
  if (!Array.isArray(capacity)) fail()
  for (const block of capacity as unknown[]) {
    if (typeof block !== 'object' || block === null || Array.isArray(block)) fail()
    const row = block as Record<string, unknown>
    if (typeof row.core !== 'string' || row.core === '' || !isSafeSegmentName(row.core)) fail()
    if (typeof row.peakBanks !== 'number' || !Number.isFinite(row.peakBanks)) fail()
    if (!Array.isArray(row.regions)) fail()
    for (const region of row.regions as unknown[]) {
      if (typeof region !== 'object' || region === null || Array.isArray(region)) fail()
      const item = region as Record<string, unknown>
      if (typeof item.region !== 'string' || item.region === '') fail()
      for (const key of ['elements', 'elemBytes', 'cols']) {
        if (typeof item[key] !== 'number' || !Number.isFinite(item[key] as number)) fail()
      }
      if (item.concurrent !== undefined && (typeof item.concurrent !== 'number' || !Number.isFinite(item.concurrent)))
        fail()
      if (item.sharedPool !== undefined && typeof item.sharedPool !== 'boolean') fail()
      if (item.exclude !== undefined) {
        if (typeof item.exclude !== 'string' || (item.exclude as string).trim() === '') {
          fail(
            `region "${String(item.region)}" declares an exclusion with an empty reason — static exclusions are not accepted`,
          )
        }
      }
    }
  }
  return capacity as CapacityBlock[]
}

/** Build the `buckyball_chip_audit` tool definition. */
export function defineChipAuditTool(config: ChipAuditConfig) {
  return defineTool({
    name: 'buckyball_chip_audit',
    description:
      '对 examples/chips/<chip>/ 做只读静态终检（单一模式、无降级开关）。结构契约六项：' +
      'chip-toml（存在且可解析）、design-chain（[designs] include 链逐级相对解析、[top] nTiles' +
      ' 与 materialize 展开数一致、core include 落位 examples/cores/<pkg>/configs/）、' +
      'sims（非空 verilator 与 p2e 两键）、core-configs（被引 core 的 configs/default.toml 与' +
      ' balldomain 注册表行规则）、core-compiler（compiler/CMakeLists.txt）、custom-configs-scala' +
      '（WithBuckyballTiles 每个实参路径都落在本 chip 目录下）。可选 capacity 参数（证据清单' +
      ' capacity: 块）时追加 core-capacity-fit（按 [bank] 实物复算 D1 单区/D2 列数区间/D3 私有' +
      ' 槽位/D5 共享池复判；region 排除理由必须非空，整块全排除 = fail）。返回 { chip, dir?, ' +
      'result: ACCEPT|REQUIRES FIX, checks[{id,pass,detail}] }，全部 pass 才 ACCEPT。用于阶段 3/5' +
      ' 交付前的静态验收；各项判定面与 D1–D5 公式见 skill chip-design-guide。只读。',
    parameters: {
      chip: {
        type: 'string',
        required: true,
        description: 'examples/chips/ 下的 chip 目录名，例如 "toy"',
      },
      capacity: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            core: { type: 'string', description: 'examples/cores/ 下的 core 目录名（判定其私有 [bank] 池）' },
            peakBanks: { type: 'integer', description: '峰值同时存活占用的 bank 数 Σ(concurrent×cols)' },
            regions: {
              type: 'array',
              items: { type: 'json' },
              description:
                '容量区清单，每项 {region, elements, elemBytes, cols, concurrent?, sharedPool?, exclude?}' +
                '；exclude 的值为非空排除理由（证据清单 region 行写作 [exclude="<理由>"]），理由为空不接受。',
            },
          },
        },
        description:
          '可选：PR 证据清单 capacity: 块的逐 core 容量声明。提供时追加 core-capacity-fit 检查' +
          '（D1 单区 lines≤cols×entries、D2 1≤cols≤32、D3 私有 Σ(concurrent×cols)≤num、' +
          'D5 按共享池槽集合 bankNum×nCores 复判（每槽深仍 bankEntries，tile 取自设计链解析出的 tile 文件、' +
          '多 tile 逐个判逐条打印）；本块 region 全部被排除即 fail（该块未判任何东西≠通过）。' +
          '缺省不跑（区域形状是设计主张，树里没有）。',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      // Sanitize first: reject path separators and traversal outright, then
      // confine the composed chip directory inside the repository root.
      if (!isSafeSegmentName(args.chip)) throw new Error(`invalid chip directory name: ${args.chip}`)
      const capacity = args.capacity === undefined ? [] : validateCapacityArgument(args.capacity)
      const repo = resolve(config.repoPath)
      const report = await runAudit(repo, args.chip, capacity)
      exec.signal.throwIfAborted()
      return JSON.stringify(report, null, 2)
    },
  })
}
