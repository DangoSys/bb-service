/**
 * `buckyball_core_ball_index` lists every core under `examples/cores/` with
 * its manifest keys (kind, compiler) and the ball registry of every
 * balldomain variant (`configs/balldomains/*.toml`): ballId, ballName,
 * ballClass, funct7, mnemonic, inBW, outBW. It also pre-computes
 * duplicate-funct7 collisions per balldomain so core selection and new-ball
 * ISA allocation can avoid collisions. Strictly read-only. Missing or
 * malformed repository data throws: a core without a manifest, a TOML in
 * `configs/balldomains/` that is not a registry, a registry row without its
 * key field, or an ISA row whose `bid` references no registered ball.
 * @module dsh-chip-designer/tools/core-ball-index
 */

import { join, relative, resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isDirectory, isFile, listDirectory, readTextFile, resolveInsideRepo } from './fs-util.ts'
import { parseToml, tomlArray, tomlNumber, tomlString, tomlTable, type TomlTable } from './toml-mini.ts'

/** Plugin config slice this tool needs. */
export interface CoreBallIndexConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** One ballISA row (mnemonic/funct7 encoding). */
export interface BallIsaEntry {
  mnemonic?: string
  funct7?: number
  /** Referencing ball id (`bid`). */
  bid?: number
}

/** One ball registry entry joined with its ISA rows. */
export interface BallEntry {
  ballId?: number
  ballName?: string
  ballClass?: string
  /** Ball config TOML as referenced by the registry (may be repo-relative). */
  config?: string
  inBW?: number
  outBW?: number
  /** ISA rows whose `bid` matches this ball id. */
  isa: BallIsaEntry[]
}

/** funct7 values used by more than one ballISA row in one balldomain. */
export interface Funct7Collision {
  funct7: number
  entries: BallIsaEntry[]
}

/** One balldomain variant (one registry TOML file). */
export interface BalldomainVariant {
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

/** One core entry of the index. */
export interface CoreSummary {
  core: string
  dir: string
  kind?: string
  /** `compiler` key of manifest.toml (what chip.toml compilerCore selects). */
  compilerKey?: string
  compilerDir?: string
  compilerCMakeLists?: boolean
  /** Directory of the core's balldomain registries, relative to the repo. */
  balldomainDir?: string
  variants: BalldomainVariant[]
}

/** Cross-balldomain funct7 reuse (informational; legal across cores). */
export interface CrossBalldomainReuse {
  funct7: number
  occurrences: { core: string, variant: string, mnemonic?: string }[]
}

/** Read and parse one balldomain registry file. */
async function summarizeRegistry(repo: string, filePath: string): Promise<BalldomainVariant> {
  const variant: BalldomainVariant = { file: relative(repo, filePath), ballCount: 0, balls: [], funct7Duplicates: [] }
  const text = await readTextFile(filePath)
  if (text === undefined) {
    // The file was listed moments earlier, so a missing read is a race.
    throw new Error(`balldomain registry ${variant.file} disappeared between listing and read`)
  }
  const registry = parseToml(text)
  const mappings = tomlArray(registry['ballIdMappings'])
  const isa = tomlArray(registry['ballISA'])
  if (mappings === undefined && isa === undefined) {
    throw new Error(`balldomain registry ${variant.file}: no ballIdMappings/ballISA keys — every configs/balldomains/*.toml is a registry`)
  }
  variant.ballNum = tomlNumber(registry['ballNum'])
  const byBallId = new Map<number, BallEntry>()
  for (const row of mappings ?? []) {
    const table = tomlTable(row)
    if (table === undefined) throw new Error(`balldomain registry ${variant.file}: ballIdMappings entry is not a table`)
    const entry: BallEntry = {
      ballId: tomlNumber(table['ballId']),
      ballName: tomlString(table['ballName']),
      ballClass: tomlString(table['ballClass']),
      config: tomlString(table['config']),
      inBW: tomlNumber(table['inBW']),
      outBW: tomlNumber(table['outBW']),
      isa: [],
    }
    if (entry.ballId === undefined) throw new Error(`balldomain registry ${variant.file}: ballIdMappings entry (ballName ${entry.ballName ?? '<missing>'}) has no ballId`)
    variant.balls.push(entry)
    byBallId.set(entry.ballId, entry)
    variant.ballCount++
  }
  for (const row of isa ?? []) {
    const table = tomlTable(row)
    if (table === undefined) throw new Error(`balldomain registry ${variant.file}: ballISA entry is not a table`)
    const entry: BallIsaEntry = {
      mnemonic: tomlString(table['mnemonic']),
      funct7: tomlNumber(table['funct7']),
      bid: tomlNumber(table['bid']),
    }
    const owner = entry.bid === undefined ? undefined : byBallId.get(entry.bid)
    if (owner === undefined) {
      // Repository data inconsistency, not missing-surface data: every ISA
      // row must attach to a registered ball of this balldomain.
      throw new Error(
        `balldomain registry ${variant.file}: ballISA row (mnemonic ${entry.mnemonic ?? '<missing>'})`
        + ` references bid ${entry.bid ?? '<missing>'}, which is not a registered ballId`,
      )
    }
    owner.isa.push(entry)
  }
  // Duplicate funct7 within one balldomain = ISA encoding collision.
  const byFunct7 = new Map<number, BallIsaEntry[]>()
  for (const entry of variant.balls.flatMap(ball => ball.isa)) {
    if (entry.funct7 === undefined) continue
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
    variants: [],
  }
  const manifestPath = join(coreDir, 'manifest.toml')
  const manifestText = await readTextFile(manifestPath)
  if (manifestText === undefined) {
    throw new Error(`core "${coreName}": ${relative(repo, manifestPath)} is missing (every core under examples/cores/ needs a manifest.toml)`)
  }
  const manifest = parseToml(manifestText)
  const core = tomlTable(manifest['core']) ?? {}
  summary.kind = tomlString(core['kind'])
  const compilerKey = tomlString(core['compiler'])
  if (compilerKey !== undefined) {
    const compilerDir = join(coreDir, compilerKey)
    summary.compilerKey = compilerKey
    summary.compilerDir = relative(repo, compilerDir)
    summary.compilerCMakeLists = await isFile(join(compilerDir, 'CMakeLists.txt'))
  }
  const balldomainDir = join(coreDir, 'configs/balldomains')
  summary.balldomainDir = relative(repo, balldomainDir)
  // Rocket-kind cores (e.g. examples/cores/rocket) register no balls and ship
  // no configs/balldomains/ at all — well-formed corpus data, decided here
  // explicitly rather than via a hidden empty-list fallback.
  if (await isDirectory(balldomainDir)) {
    const registryFiles = (await listDirectory(balldomainDir))
      .filter(entry => entry.kind === 'file' && entry.name.endsWith('.toml'))
    for (const entry of registryFiles) {
      const filePath = resolveInsideRepo(repo, balldomainDir, entry.name, 'balldomain registry')
      summary.variants.push(await summarizeRegistry(repo, filePath))
    }
  }
  return summary
}

/** Build the `buckyball_core_ball_index` tool definition. */
export function defineCoreBallIndexTool(config: CoreBallIndexConfig) {
  return defineTool({
    name: 'buckyball_core_ball_index',
    description:
      '列出本地 buckyball 仓库 examples/cores/ 下全部 core 的 manifest 关键字（kind/compiler/'
      + 'compiler 目录 CMakeLists 存在性）与每个 balldomain 变体（configs/balldomains/*.toml）的 '
      + 'ball 注册表：ballId/ballName/ballClass/funct7/mnemonic/inBW/outBW，并给出每个 balldomain '
      + '内的 funct7 重复（ISA 编码冲突）与跨 balldomain funct7 复用表。用于 core 选型与新 ball 的 '
      + 'funct7 冲突预检。只读。',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      const repo = resolve(config.repoPath)
      const coresDir = join(repo, 'examples/cores')
      if (!(await isDirectory(coresDir))) {
        throw new Error(
          `buckyball_core_ball_index: ${coresDir} does not exist`
          + ` — check the plugin config repoPath (currently "${config.repoPath}")`,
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
              if (isa.funct7 === undefined) continue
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
      return JSON.stringify({
        repo: repo,
        coreCount: cores.length,
        cores: cores,
        crossBalldomainFunct7Reuse: crossBalldomainFunct7Reuse,
      }, null, 2)
    },
  })
}
