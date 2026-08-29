/**
 * `buckyball_chip_index` lists every chip under `examples/chips/` with its
 * compiler core, runtime bemu manifest, and the resolved per-tile core list
 * parsed from the topology TOML (`[[tiles]]` includes, `[[cores]]` /
 * `[coreTemplate]` inside tile files). Strictly read-only. Declared runtime
 * paths (bemu/bemuCore/bemuTile, core includes) surface existence as data;
 * structural references that are missing or malformed (topology chain, tile
 * files, chip/core manifests) throw.
 *
 * Tile counting follows the TomlConfigLoader.scala semantics exactly: a
 * topology-level `[tileTemplate] count = N` materializes N copies of one tile
 * (loader `Seq.fill(count)`) and takes precedence over `[[tiles]]`; explicit
 * `[[tiles]]` entries count one each. `nTiles` must equal the expanded
 * `expandedTileCount`; a `[tileTemplate]` topology reports its single tile
 * with `instances = N`.
 * @module dsh-chip-designer/tools/chip-index
 */

import { join, relative, resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isDirectory, isFile, listDirectory, readTextFile, resolveInsideRepo } from './fs-util.ts'
import { parseToml, tomlArray, tomlNumber, tomlString, tomlTable, type TomlTable } from './toml-mini.ts'

/** Plugin config slice this tool needs. */
export interface ChipIndexConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** One resolved core reference inside a tile (expanded for templates). */
export interface CoreReference {
  /** Optional per-instance core name (poly-style `[[cores]] name = ...`). */
  name?: string
  /** Resolved include target, relative to the repository root. */
  include: string
  /** `true` when the resolved include target is an existing file. */
  exists: boolean
  /** Template replication count (`[coreTemplate] count`). */
  count?: number
}

/** One tile file resolved from the topology. */
export interface TileSummary {
  /** Tile file path relative to the repository root. */
  path: string
  /** Number of core instances after template expansion. */
  coreCount: number
  cores: CoreReference[]
  /**
   * Tile replication count when the topology uses a top-level
   * `[tileTemplate] count = N` (loader `Seq.fill(count)`); absent for
   * explicit `[[tiles]]` entries, which count one each.
   */
  instances?: number
}

/** Topology summary for one chip. */
export interface TopologySummary {
  /** `topology` value as written in chip.toml (doc-only field upstream). */
  declared?: string
  /** Resolved topology TOML path relative to the repository root. */
  path?: string
  nTiles?: number
  tiles: TileSummary[]
  /**
   * Number of tiles the loader materializes ([[tiles]] entries, or
   * `[tileTemplate] count`); TomlConfigLoader.scala hard-checks
   * `nTiles == expandedTileCount`.
   */
  expandedTileCount: number
}

/** One chip entry of the index. */
export interface ChipSummary {
  name: string
  /** Chip directory relative to the repository root. */
  dir: string
  /** `true` when `[chip] name` equals the directory name (upstream hard rule). */
  nameMatchesDir: boolean
  compilerCore?: {
    core: string
    dir: string
    dirExists: boolean
    /** `compiler` key of the core's manifest.toml, when present. */
    compilerKey?: string
    compilerDir?: string
    compilerDirExists?: boolean
  }
  bemu?: { declared: string, path: string, exists: boolean }
  bemuCore?: { declared: string, path: string, exists: boolean }
  bemuTile?: { declared: string, path: string, exists: boolean }
  topology: TopologySummary
}

/**
 * Resolve a chip.toml runtime path (relative to the chip dir) and check it.
 * Existence is data — declared runtime paths may legitimately not exist yet —
 * while an include escaping the repository throws.
 */
async function runtimePath(
  repo: string,
  chipDir: string,
  declared: string | undefined,
): Promise<{ declared: string, path: string, exists: boolean } | undefined> {
  if (declared === undefined) return undefined
  const path = resolveInsideRepo(repo, chipDir, declared, 'runtime path')
  return { declared, path: relative(repo, path), exists: await isFile(path) }
}

/** Resolve one `include` reference relative to the including file. */
async function resolveInclude(
  repo: string,
  baseDir: string,
  include: string,
  name?: string,
  count?: number,
): Promise<CoreReference> {
  const path = resolveInsideRepo(repo, baseDir, include, 'include')
  return {
    include: relative(repo, path),
    exists: await isFile(path),
    ...(name !== undefined ? { name } : {}),
    ...(count !== undefined ? { count } : {}),
  }
}

/** Parse a tile file into its resolved core references. */
async function summarizeTile(repo: string, tilePath: string): Promise<TileSummary> {
  const tileDir = resolve(tilePath, '..')
  const text = await readTextFile(tilePath)
  if (text === undefined) {
    // The tile include was resolved, so a missing file is an include pointing
    // at nothing — the topology parse cannot proceed.
    throw new Error(`tile file ${relative(repo, tilePath)} does not exist (its include resolved to a missing file)`)
  }
  const tile = parseToml(text)
  const summary: TileSummary = {
    path: relative(repo, tilePath),
    coreCount: 0,
    cores: [],
  }
  for (const entry of tomlArray(tile['cores']) ?? []) {
    const core = tomlTable(entry)
    if (core === undefined) throw new Error(`tile ${summary.path}: [[cores]] entry is not a table`)
    const include = tomlString(core['include'])
    if (include === undefined) throw new Error(`tile ${summary.path}: [[cores]] entry has no include`)
    const reference = await resolveInclude(repo, tileDir, include, tomlString(core['name']))
    summary.cores.push(reference)
    summary.coreCount += 1
  }
  const template = tomlTable(tile['coreTemplate'])
  if (template !== undefined) {
    const include = tomlString(template['include'])
    if (include === undefined) throw new Error(`tile ${summary.path}: [coreTemplate] has no include`)
    const count = tomlNumber(template['count'])
    if (count === undefined) throw new Error(`tile ${summary.path}: [coreTemplate] has no count`)
    const reference = await resolveInclude(repo, tileDir, include, undefined, count)
    summary.cores.push(reference)
    summary.coreCount += count
  }
  return summary
}

/** Parse the topology TOML of one chip. */
async function summarizeTopology(repo: string, chipDir: string, declared: string | undefined): Promise<TopologySummary> {
  if (declared === undefined) return { tiles: [], expandedTileCount: 0 }
  const topologyPath = resolveInsideRepo(repo, chipDir, declared, 'topology')
  const text = await readTextFile(topologyPath)
  if (text === undefined) {
    throw new Error(`topology TOML ${relative(repo, topologyPath)} (declared as "${declared}" in chip.toml) does not exist`)
  }
  const topology = parseToml(text)
  const summary: TopologySummary = {
    declared,
    path: relative(repo, topologyPath),
    nTiles: tomlNumber(tomlTable(topology['top'])?.['nTiles']),
    tiles: [],
    expandedTileCount: 0,
  }
  const topologyDir = resolve(topologyPath, '..')
  // TomlConfigLoader.parseTiles: a top-level [tileTemplate] repeats one tile
  // `count` times (Seq.fill) and takes precedence over [[tiles]]; the loader
  // reads `count` from the merged table (included file base, local override).
  const template = tomlTable(topology['tileTemplate'])
  if (template !== undefined) {
    const include = tomlString(template['include'])
    if (include === undefined) {
      throw new Error(`topology ${summary.path}: [tileTemplate] has no include (inline tile content is outside the loader subset this tool parses)`)
    }
    let count = tomlNumber(template['count'])
    if (count === undefined) {
      const includedText = await readTextFile(resolveInsideRepo(repo, topologyDir, include, 'tileTemplate include'))
      if (includedText !== undefined) count = tomlNumber(parseToml(includedText)['count'])
    }
    if (count === undefined) {
      throw new Error(`topology ${summary.path}: [tileTemplate] has no count (neither locally nor in the included file)`)
    }
    const tilePath = resolveInsideRepo(repo, topologyDir, include, 'tileTemplate include')
    const tile = await summarizeTile(repo, tilePath)
    summary.tiles.push({ ...tile, instances: count })
    summary.expandedTileCount = count
    return summary
  }
  for (const entry of tomlArray(topology['tiles']) ?? []) {
    const tile = tomlTable(entry)
    const include = tile === undefined ? undefined : tomlString(tile['include'])
    if (include === undefined) {
      throw new Error(`topology ${summary.path}: [[tiles]] entry is not a table with an include key`)
    }
    const tilePath = resolveInsideRepo(repo, topologyDir, include, 'tile include')
    summary.tiles.push(await summarizeTile(repo, tilePath))
    summary.expandedTileCount += 1
  }
  return summary
}

/** Collect the index entry for one chip directory. */
async function summarizeChip(repo: string, chipDirName: string): Promise<ChipSummary> {
  const chipDir = join(repo, 'examples/chips', chipDirName)
  const chipTomlPath = join(chipDir, 'chip.toml')
  const summary: ChipSummary = {
    name: chipDirName,
    dir: relative(repo, chipDir),
    nameMatchesDir: false,
    topology: { tiles: [], expandedTileCount: 0 },
  }

  const text = await readTextFile(chipTomlPath)
  if (text === undefined) {
    // The execute loop skips chip dirs without chip.toml, so this is a
    // listing-to-read race — unexpected.
    throw new Error(`examples/chips/${chipDirName}/chip.toml disappeared between listing and read`)
  }
  const chipToml = parseToml(text)

  const chipTable = tomlTable(chipToml['chip']) ?? {}
  const runtime = tomlTable(chipToml['runtime']) ?? {}
  const name = tomlString(chipTable['name'])
  if (name === undefined) {
    throw new Error(
      `examples/chips/${chipDirName}/chip.toml: [chip] name is missing`
      + ` (chip.py hard-requires it, and it must equal the directory name)`,
    )
  }
  summary.name = name
  summary.nameMatchesDir = name === chipDirName

  const compilerCore = tomlString(chipTable['compilerCore'])
  if (compilerCore !== undefined) {
    const coreDir = join(repo, 'examples/cores', compilerCore)
    const coreEntry: ChipSummary['compilerCore'] = {
      core: compilerCore,
      dir: relative(repo, coreDir),
      dirExists: await isDirectory(coreDir),
    }
    if (coreEntry.dirExists) {
      const manifestPath = join(coreDir, 'manifest.toml')
      const manifest = await readTextFile(manifestPath)
      if (manifest === undefined) {
        throw new Error(`compilerCore "${compilerCore}": ${relative(repo, manifestPath)} is missing (the core directory exists)`)
      }
      const compilerKey = tomlString(tomlTable(parseToml(manifest)['core'])?.['compiler'])
      if (compilerKey !== undefined) {
        const compilerDir = join(coreDir, compilerKey)
        coreEntry.compilerKey = compilerKey
        coreEntry.compilerDir = relative(repo, compilerDir)
        coreEntry.compilerDirExists = await isDirectory(compilerDir)
      }
    }
    summary.compilerCore = coreEntry
  }

  summary.bemu = await runtimePath(repo, chipDir, tomlString(runtime['bemu']))
  summary.bemuCore = await runtimePath(repo, chipDir, tomlString(runtime['bemuCore']))
  summary.bemuTile = await runtimePath(repo, chipDir, tomlString(runtime['bemuTile']))
  summary.topology = await summarizeTopology(repo, chipDir, tomlString(chipTable['topology']))
  return summary
}

/** Build the `buckyball_chip_index` tool definition. */
export function defineChipIndexTool(config: ChipIndexConfig) {
  return defineTool({
    name: 'buckyball_chip_index',
    description:
      '列出本地 buckyball 仓库 examples/chips/ 下全部 chip：compilerCore（含 core 目录与'
      + 'compiler 包存在性）、[runtime] bemu/bemuCore/bemuTile 清单路径与存在性、拓扑 TOML '
      + '路径、nTiles 与逐 tile 解析出的 core 列表（含 [[cores]]/coreTemplate 展开与 include '
      + '存在性）。用于新 chip 设计的阶段 0 适配性论证与阶段 1 拓扑/命名参考。只读。',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      const repo = resolve(config.repoPath)
      const chipsDir = join(repo, 'examples/chips')
      if (!(await isDirectory(chipsDir))) {
        throw new Error(
          `buckyball_chip_index: ${chipsDir} does not exist`
          + ` — check the plugin config repoPath (currently "${config.repoPath}")`,
        )
      }
      const chipNames = (await listDirectory(chipsDir))
        .filter(entry => entry.kind === 'directory')
        .map(entry => entry.name)
      const chips: ChipSummary[] = []
      for (const chipName of chipNames) {
        if (!(await isFile(join(chipsDir, chipName, 'chip.toml')))) continue
        chips.push(await summarizeChip(repo, chipName))
      }
      exec.signal.throwIfAborted()
      return JSON.stringify({ repo: repo, chipCount: chips.length, chips: chips }, null, 2)
    },
  })
}
