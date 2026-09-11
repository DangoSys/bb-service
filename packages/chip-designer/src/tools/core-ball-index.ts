/**
 * `buckyball_core_ball_index` lists every core under `examples/cores/` with
 * the domain references declared in its aggregate `configs/default.toml`
 * (balldomain/memdomain/frontend/gpdomain/core — rocket-only cores such as
 * `rocket` legitimately declare none), the `[bank]` geometry (`num`/`width`/
 * `entries`) of the referenced memdomain — the single-core capacity fact
 * source, core-private because the bank pool is never pooled across cores —,
 * the ball registry of every top-level
 * `configs/balldomains/*.toml` file (ballNum, ballIdMappings, ballISA; an
 * empty registry like rocket's is legal), and `compiler/CMakeLists.txt`
 * existence. It also pre-computes duplicate-funct7 collisions per balldomain
 * so core selection and new-ball ISA allocation can avoid collisions.
 * Strictly read-only. Missing or malformed repository data throws: a TOML in
 * `configs/balldomains/` that is not a registry (both `ballIdMappings` and
 * `ballISA` are required), a mappings row without ballId/ballName/ballClass, a
 * ballISA row without mnemonic/funct7, an ISA row whose `bid` references no
 * registered ball, or a memdomain whose `[bank]` table is absent or malformed
 * (the upstream derivation dies on that shape, so the index dies here too —
 * no `bank: null` softening; a broken memdomain is unexpected repository
 * data and must fail loudly, not be reported as a null fact). The row rules
 * live in the exported `parseBalldomainRegistry` reader — the single on-disk
 * registry parser, shared with chip-audit.ts.
 * Variant ball configs in `configs/balldomains/**` subdirectories are not
 * registries and are not enumerated.
 * @module dsh-chip-designer/tools/core-ball-index
 */

import { join, relative, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isDirectory, isFile, listDirectory, readTextFile, resolveInsideRepo } from './fs-util.ts'
import { parseToml, tomlArray, tomlNumber, tomlString, tomlTable, type TomlTable } from './toml-mini.ts'
import { resolveRepoPath, type RepoPathConfig } from '../repo-path.ts'

/** One ballISA row (mnemonic/funct7 encoding, attached to a registered ball). */
interface BallIsaEntry {
  mnemonic: string
  funct7: number
  /** Referencing ball id (`bid`). */
  bid: number
}

/** One ball registry entry joined with its ISA rows. */
export interface BallEntry {
  ballId: number
  ballName: string
  ballClass: string
  /** Ball config TOML as referenced by the registry (may be repo-relative). */
  config?: string
  inBW?: number
  outBW?: number
  /** ISA rows whose `bid` matches this ball id. */
  isa: BallIsaEntry[]
}

/** funct7 values used by more than one ballISA row in one balldomain. */
interface Funct7Collision {
  funct7: number
  entries: BallIsaEntry[]
}

/** One balldomain registry (one top-level TOML file). */
interface BalldomainVariant {
  /** Registry file path relative to the repository root. */
  file: string
  /** `ballNum` as declared in the registry. */
  ballNum?: number
  /** Number of `ballIdMappings` rows actually present. */
  ballCount: number
  balls: BallEntry[]
  /** Duplicate funct7 assignments within this balldomain. */
  funct7Duplicates: Funct7Collision[]
}

/**
 * `[bank]` geometry of a memdomain — the single-core capacity facts the
 * stage-0 capacity evidence chain judges against. The bank pool is
 * core-private (the upstream derivation reads it per core instance and the
 * profile-vs-CoreInstance cross-check forbids pooling across cores), so `num`
 * is the concurrency slot count, `width` the row width in bits (row bytes =
 * width/8) and `entries` the rows per bank.
 */
export interface BankGeometry {
  /** Physical banks of this core's private pool (the slot dimension). */
  num: number
  /** Bank row width in bits; the row byte count is width/8. */
  width: number
  /** Rows per bank (the depth dimension). */
  entries: number
}

/** One domain reference declared in a core's configs/default.toml. */
interface DomainReference {
  /** Reference key (`balldomain`, `memdomain`, `frontend`, `gpdomain`, `core`). */
  key: string
  /** Referenced path as written (relative to the core's configs/ dir). */
  target: string
  /** Resolved path relative to the repository root. */
  path: string
  /** `true` when the referenced file exists. */
  exists: boolean
  /**
   * `[bank]` geometry, read only for the `memdomain` reference (the capacity
   * fact source). A memdomain whose `[bank]` table is absent or malformed
   * throws: the upstream derivation hard-dies on that shape, so a broken
   * geometry is unexpected repository data, not a fact of one core.
   */
  bank?: BankGeometry
}

/** One core entry of the index. */
interface CoreSummary {
  core: string
  dir: string
  /** Domain references from configs/default.toml (empty for rocket-only cores). */
  domains: DomainReference[]
  /** Directory of the core's balldomain registries, relative to the repo. */
  balldomainDir: string
  variants: BalldomainVariant[]
  /** Fixed-name compiler package (`compiler/` — upstream hardcodes it). */
  compiler: { dir: string; dirExists: boolean; cmakeLists: boolean }
}

/** Cross-balldomain funct7 reuse (informational; legal across cores). */
interface CrossBalldomainReuse {
  funct7: number
  occurrences: { core: string; variant: string; mnemonic: string }[]
}

/** Domain keys of a core aggregate config, in declaration order. */
const DOMAIN_KEYS = ['balldomain', 'memdomain', 'frontend', 'gpdomain', 'core'] as const

/** One validated balldomain registry (ball rows joined with their ISA rows). */
interface ParsedRegistry {
  ballNum?: number
  balls: BallEntry[]
}

/**
 * Read the `[bank]` geometry out of one parsed memdomain TOML. The three keys
 * must all be positive **integers** and `width` a multiple of 8 — exactly the
 * gates `bank_params` (`bbdev/api/steps/config/scripts/2_parameter_derivation.py`)
 * puts on the same table; anything else is malformed repository data and
 * throws (never a silent "no capacity facts"). The integrality is not
 * decoration: upstream gates on `isinstance(x, int)`, so a `entries = 1024.5`
 * that our TOML reader happily returns as a finite number dies the derivation
 * there and must die here too — otherwise the capacity gate would compute its
 * bounds from a geometry the build refuses to accept.
 */
export function parseBankGeometry(memdomain: TomlTable, label: string): BankGeometry {
  const bank = tomlTable(memdomain['bank'])
  if (bank === undefined) {
    throw new Error(`memdomain ${label}: no [bank] table (bank_params dies on this shape)`)
  }
  const num = tomlNumber(bank['num'])
  const width = tomlNumber(bank['width'])
  const entries = tomlNumber(bank['entries'])
  // `isInteger` first, then the range/step gates — the same order upstream
  // reads (`isinstance(..., int)` before `<= 0` / `% 8`).
  const show = (value: unknown): string => (value === undefined ? '<missing>' : String(value))
  const problems: string[] = []
  if (num === undefined || !Number.isInteger(num) || num <= 0) {
    problems.push(
      `bank.num must be a positive integer (bank_params requires isinstance(num, int) and num > 0; got ${show(bank['num'])})`,
    )
  }
  if (width === undefined || !Number.isInteger(width) || width <= 0 || width % 8 !== 0) {
    problems.push(`bank.width must be a positive integer multiple of 8 (got ${show(bank['width'])})`)
  }
  if (entries === undefined || !Number.isInteger(entries) || entries <= 0) {
    problems.push(`bank.entries must be a positive integer (got ${show(bank['entries'])})`)
  }
  if (problems.length > 0) {
    throw new Error(`memdomain ${label}: ${problems.join('; ')}`)
  }
  return { num: num as number, width: width as number, entries: entries as number }
}

/**
 * Parse and validate one balldomain registry TOML (already parsed) into its
 * ball rows. This is the shared on-disk reader: chip-audit.ts audits the same
 * registries — a mappings row missing any of ballId/ballName/ballClass, a
 * ballISA row missing mnemonic/funct7, or an ISA row whose `bid` references no
 * registered ball of this balldomain throws with a
 * `balldomain registry <label>:` prefix; nothing is silently skipped.
 */
export function parseBalldomainRegistry(registry: TomlTable, label: string): ParsedRegistry {
  const mappings = tomlArray(registry['ballIdMappings'])
  const isa = tomlArray(registry['ballISA'])
  if (mappings === undefined || isa === undefined) {
    throw new Error(
      `balldomain registry ${label}: missing ballIdMappings/ballISA arrays` +
        ' (both keys are required; a TOML without them is not a registry)',
    )
  }
  const byBallId = new Map<number, BallEntry>()
  for (const row of mappings) {
    const table = tomlTable(row)
    if (table === undefined) throw new Error(`balldomain registry ${label}: ballIdMappings entry is not a table`)
    const ballId = tomlNumber(table['ballId'])
    const ballName = tomlString(table['ballName'])
    const ballClass = tomlString(table['ballClass'])
    if (ballId === undefined || ballName === undefined || ballClass === undefined) {
      throw new Error(
        `balldomain registry ${label}: ballIdMappings entry is missing one of` +
          ` ballId/ballName/ballClass (got ballId ${ballId ?? '<missing>'},` +
          ` ballName ${ballName ?? '<missing>'}, ballClass ${ballClass ?? '<missing>'})`,
      )
    }
    byBallId.set(ballId, {
      ballId,
      ballName,
      ballClass,
      config: tomlString(table['config']),
      inBW: tomlNumber(table['inBW']),
      outBW: tomlNumber(table['outBW']),
      isa: [],
    })
  }
  for (const row of isa) {
    const table = tomlTable(row)
    if (table === undefined) throw new Error(`balldomain registry ${label}: ballISA entry is not a table`)
    const mnemonic = tomlString(table['mnemonic'])
    const funct7 = tomlNumber(table['funct7'])
    const bid = tomlNumber(table['bid'])
    if (mnemonic === undefined || funct7 === undefined) {
      throw new Error(
        `balldomain registry ${label}: ballISA row (bid ${bid ?? '<missing>'}) is missing` +
          ` mnemonic/funct7 (got mnemonic ${mnemonic ?? '<missing>'}, funct7 ${funct7 ?? '<missing>'})`,
      )
    }
    if (bid === undefined) {
      throw new Error(
        `balldomain registry ${label}: ballISA row (mnemonic ${mnemonic})` +
          ' references bid <missing>, which is not a registered ballId',
      )
    }
    const owner = byBallId.get(bid)
    if (owner === undefined) {
      // Repository data inconsistency, not missing-surface data: every ISA
      // row must attach to a registered ball of this balldomain.
      throw new Error(
        `balldomain registry ${label}: ballISA row (mnemonic ${mnemonic})` +
          ` references bid ${bid}, which is not a registered ballId`,
      )
    }
    owner.isa.push({ mnemonic, funct7, bid })
  }
  return { ballNum: tomlNumber(registry['ballNum']), balls: [...byBallId.values()] }
}

/** Read and summarize one balldomain registry file. */
async function summarizeRegistry(repo: string, filePath: string): Promise<BalldomainVariant> {
  const variant: BalldomainVariant = { file: relative(repo, filePath), ballCount: 0, balls: [], funct7Duplicates: [] }
  const text = await readTextFile(filePath)
  if (text === undefined) {
    // The file was listed moments earlier, so a missing read is a race.
    throw new Error(`balldomain registry ${variant.file} disappeared between listing and read`)
  }
  const parsed = parseBalldomainRegistry(parseToml(text), variant.file)
  variant.ballNum = parsed.ballNum
  variant.balls = parsed.balls
  variant.ballCount = parsed.balls.length
  // Duplicate funct7 within one balldomain = ISA encoding collision.
  const byFunct7 = new Map<number, BallIsaEntry[]>()
  for (const entry of variant.balls.flatMap(ball => ball.isa)) {
    const bucket = byFunct7.get(entry.funct7) ?? []
    bucket.push(entry)
    byFunct7.set(entry.funct7, bucket)
  }
  for (const [funct7, entries] of [...byFunct7.entries()].sort((a, b) => a[0] - b[0])) {
    if (entries.length > 1) variant.funct7Duplicates.push({ funct7, entries })
  }
  return variant
}

/** Collect the index entry for one core directory. */
async function summarizeCore(repo: string, coreName: string): Promise<CoreSummary> {
  const coreDir = join(repo, 'examples/cores', coreName)
  const summary: CoreSummary = {
    core: coreName,
    dir: relative(repo, coreDir),
    domains: [],
    balldomainDir: relative(repo, join(coreDir, 'configs/balldomains')),
    variants: [],
    compiler: {
      dir: relative(repo, join(coreDir, 'compiler')),
      dirExists: await isDirectory(join(coreDir, 'compiler')),
      cmakeLists: await isFile(join(coreDir, 'compiler/CMakeLists.txt')),
    },
  }
  const defaultText = await readTextFile(join(coreDir, 'configs/default.toml'))
  if (defaultText === undefined) {
    throw new Error(
      `core "${coreName}": ${relative(repo, join(coreDir, 'configs/default.toml'))} is missing (every core ships this aggregate config)`,
    )
  }
  const defaults = parseToml(defaultText)
  const configsDir = join(coreDir, 'configs')
  for (const key of DOMAIN_KEYS) {
    const target = tomlString(defaults[key])
    if (target === undefined) continue
    const path = resolveInsideRepo(repo, configsDir, target, `core "${coreName}" ${key} reference`)
    const exists = await isFile(path)
    const domain: DomainReference = { key: key, target: target, path: relative(repo, path), exists: exists }
    // The memdomain is the single-core capacity fact source: read its [bank]
    // geometry (num/width/entries) alongside the reference itself. A broken or
    // missing [bank] shape throws — the upstream derivation dies on that shape
    // too, and a null fact would let the capacity gate compute bounds from a
    // geometry the build refuses to accept.
    if (key === 'memdomain' && exists) {
      const text = await readTextFile(path)
      if (text === undefined) {
        throw new Error(`memdomain ${domain.path} disappeared between listing and read`)
      }
      domain.bank = parseBankGeometry(parseToml(text), domain.path)
    }
    summary.domains.push(domain)
  }
  // Registry enumeration is top-level only: subdirectory TOMLs under
  // configs/balldomains/ are per-ball variant configs, not registries.
  const balldomainDir = join(coreDir, 'configs/balldomains')
  if (await isDirectory(balldomainDir)) {
    const registryFiles = (await listDirectory(balldomainDir)).filter(
      entry => entry.kind === 'file' && entry.name.endsWith('.toml'),
    )
    for (const entry of registryFiles) {
      const filePath = resolveInsideRepo(repo, balldomainDir, entry.name, 'balldomain registry')
      summary.variants.push(await summarizeRegistry(repo, filePath))
    }
  }
  return summary
}

/** Build the `buckyball_core_ball_index` tool definition. */
export function defineCoreBallIndexTool(ctx: Context, config: RepoPathConfig) {
  return defineTool({
    name: 'buckyball_core_ball_index',
    description:
      '列出本地 buckyball 仓库 examples/cores/ 下全部 core 的 configs/default.toml 五域引用' +
      '（balldomain/memdomain/frontend/gpdomain/core，纯 Rocket core 如 rocket 可不声明）与' +
      ' memdomain 的 [bank] 几何 {num,width,entries}——单核容量判定的事实源，bank 池是 core' +
      ' 级私有、不并池；[bank] 形状坏（缺表、非整数、num/entries 非正、width 不是 8 的倍数）' +
      ' 直接抛错。另回 configs/balldomains/ 顶层注册表（ballNum/ballIdMappings/ballISA，' +
      ' 空注册表为合法）与 compiler/CMakeLists.txt 存在性，以及每个 balldomain 内的 funct7' +
      ' 重复（ISA 编码冲突）与跨 balldomain funct7 复用表。用于 core 选型、新 ball 的 funct7' +
      ' 冲突预检与阶段 0 单核容量判定。只读，无参数。容量证据链方法与公式见 skill' +
      ' chip-design-guide。',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      const repo = resolve(resolveRepoPath(ctx, config))
      const coresDir = join(repo, 'examples/cores')
      if (!(await isDirectory(coresDir))) {
        throw new Error(
          `buckyball_core_ball_index: ${coresDir} does not exist` +
            ` — the resolved buckyball checkout is "${repo}" (config.repoPath override or the env-builder selection)`,
        )
      }
      const coreNames = (await listDirectory(coresDir))
        .filter(entry => entry.kind === 'directory')
        .map(entry => entry.name)
      const cores: CoreSummary[] = []
      for (const coreName of coreNames) {
        cores.push(await summarizeCore(repo, coreName))
      }
      // Informational cross-balldomain view: same funct7 registered in more
      // than one (core, balldomain) — legal today, but the new-ball designer
      // must see it before picking an encoding.
      const reuse = new Map<number, CrossBalldomainReuse['occurrences']>()
      for (const core of cores) {
        for (const variant of core.variants) {
          for (const ball of variant.balls) {
            for (const isa of ball.isa) {
              const occurrences = reuse.get(isa.funct7) ?? []
              occurrences.push({ core: core.core, variant: variant.file, mnemonic: isa.mnemonic })
              reuse.set(isa.funct7, occurrences)
            }
          }
        }
      }
      const crossBalldomainFunct7Reuse: CrossBalldomainReuse[] = [...reuse.entries()]
        .filter(([, occurrences]) => new Set(occurrences.map(item => `${item.core}:${item.variant}`)).size > 1)
        .sort((a, b) => a[0] - b[0])
        .map(([funct7, occurrences]) => ({ funct7, occurrences }))
      exec.signal.throwIfAborted()
      return JSON.stringify(
        {
          repo: repo,
          coreCount: cores.length,
          cores: cores,
          crossBalldomainFunct7Reuse: crossBalldomainFunct7Reuse,
        },
        null,
        2,
      )
    },
  })
}
