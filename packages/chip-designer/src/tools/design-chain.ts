/**
 * Shared `[designs]` include-chain traversal for the chip-designer tools.
 *
 * `walkDesignChain` walks one chip's design chain in exactly one place:
 * `configs/chip.toml` `[designs] include` → design TOML → per-`[[tiles]]` row
 * or `[tileTemplate]` tile file → `[[cores]]` rows / `[coreTemplate]`. Tile
 * counting mirrors the upstream pipeline (`2_parameter_derivation.iter_topology_tiles`):
 * non-empty `[[tiles]]` wins, else `[tileTemplate] count = N` materializes N
 * copies of one tile; the pipeline then hard-checks `len(tiles) == top.nTiles`
 * (mirrored in `ChipLoader.scala`). Design and tile files carry a local
 * `count`/`include` — no merged-table fallback and no defaulted count: the
 * upstream derivation requires them inline.
 *
 * Every structural defect is handed to the `report` sink with a canonical
 * message; the callers decide the surface — chip-audit.ts records problems as
 * data, chip-index.ts throws on the first one. Facts a caller may want as data
 * (core include existence, a missing `[top] nTiles`, the nTiles comparison)
 * ride on the returned walk instead of being reported, and the walk aborts
 * the materialization count when a count or a tile file is missing
 * (`expansionComplete = false`) so neither side can compare a partial count
 * against `nTiles`.
 * @module dsh-chip-designer/tools/design-chain
 */

import { join, relative, resolve } from 'node:path'
import { isFile, readTextFile, resolveInsideRepo } from './fs-util.ts'
import { parseToml, tomlArray, tomlNumber, tomlString, tomlTable, type TomlTable } from './toml-mini.ts'

/** Report one structural defect of the chain. */
export type ProblemReport = (problem: string) => void

/** One resolved core reference of a tile (`[[cores]]` row or `[coreTemplate]`). */
export interface ChainCoreRef {
  /** Resolved include target, relative to the repository root. */
  include: string
  /** `true` when the resolved include target is an existing file. */
  exists: boolean
  /** Core package extracted from `.../cores/<pkg>/configs/...` include paths. */
  pkg?: string
  /** `[[cores]]` role name when declared (rows only). */
  name?: string
  /** Template replication count (`[coreTemplate] count`; template refs only). */
  count?: number
}

/** One tile file resolved from the design chain. */
export interface ChainTile {
  /** Tile file path relative to the repository root. */
  path: string
  /** Number of core instances after `[coreTemplate]` expansion. */
  coreCount: number
  cores: ChainCoreRef[]
  /** `tile_id` as declared on the `[[tiles]]` entry (rows only, data). */
  tileId?: number
  /**
   * Tile replication count when the design uses a top-level
   * `[tileTemplate] count = N`; absent for explicit `[[tiles]]` rows, which
   * count one each.
   */
  instances?: number
}

/** Design-chain summary of one chip. */
export interface ChainWalk {
  /** Design TOML path relative to the repository root (set once it parsed). */
  path?: string
  nTiles?: number
  tiles: ChainTile[]
  /**
   * Number of tiles the chain materializes (`[[tiles]]` rows one each,
   * `[tileTemplate]` its count).
   */
  expandedTileCount: number
  /**
   * `false` when a declared entry carried no count or its tile file could not
   * be resolved — the materialized count is partial, so the nTiles equality
   * must not be checked.
   */
  expansionComplete: boolean
}

/** Extract the core package from a `.../cores/<pkg>/configs/...` path. */
function corePackage(repoRelativePath: string): string | undefined {
  const parts = repoRelativePath.split('/')
  const index = parts.indexOf('cores')
  return index >= 0 && index + 1 < parts.length ? parts[index + 1] : undefined
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Resolve one core include relative to its tile file. Existence and the core
 * package ride on the returned reference as data; only an include escaping
 * the repository is a reported problem (there is no resolvable path to
 * surface).
 */
async function resolveCoreInclude(
  repo: string,
  tileDir: string,
  include: string,
  tileRel: string,
  report: ProblemReport,
): Promise<ChainCoreRef | undefined> {
  let path: string
  try {
    path = resolveInsideRepo(repo, tileDir, include, 'core include')
  } catch (error) {
    report(`tile ${tileRel}: core include "${include}" escapes the repository: ${messageOf(error)}`)
    return undefined
  }
  const rel = relative(repo, path)
  const pkg = corePackage(rel)
  return {
    include: rel,
    exists: await isFile(path),
    ...(pkg !== undefined ? { pkg } : {}),
  }
}

/**
 * Read and summarize one tile file of the chain. `undefined` (with a reported
 * problem) when the include escapes, the file is missing, or it does not
 * parse. A `[coreTemplate]` without its inline `count` is reported and not
 * resolved; a tile declaring neither `[[cores]]` nor `[coreTemplate]` is
 * reported.
 */
async function walkTile(
  repo: string,
  designDir: string,
  tileInclude: string,
  report: ProblemReport,
): Promise<ChainTile | undefined> {
  let tilePath: string
  try {
    tilePath = resolveInsideRepo(repo, designDir, tileInclude, 'tile include')
  } catch (error) {
    report(`tile include "${tileInclude}" escapes the repository: ${messageOf(error)}`)
    return undefined
  }
  const tileRel = relative(repo, tilePath)
  const text = await readTextFile(tilePath)
  if (text === undefined) {
    report(`tile file ${tileRel} does not exist (its include resolved to a missing file)`)
    return undefined
  }
  let tile: TomlTable
  try {
    tile = parseToml(text)
  } catch (error) {
    report(`tile file ${tileRel} parse error (${messageOf(error)})`)
    return undefined
  }
  const tileDir = resolve(tilePath, '..')
  const cores: ChainCoreRef[] = []
  let coreCount = 0
  const rows = tomlArray(tile['cores']) ?? []
  for (const row of rows) {
    const core = tomlTable(row)
    if (core === undefined) {
      report(`tile ${tileRel}: [[cores]] entry is not a table`)
      continue
    }
    const include = tomlString(core['include'])
    if (include === undefined) {
      const coreId = tomlNumber(core['core_id'])
      report(`tile ${tileRel}: [[cores]]${coreId === undefined ? '' : ` (core_id ${coreId})`} entry has no include`)
      continue
    }
    const reference = await resolveCoreInclude(repo, tileDir, include, tileRel, report)
    if (reference === undefined) continue
    const name = tomlString(core['name'])
    cores.push({ ...reference, ...(name !== undefined ? { name } : {}) })
    coreCount += 1
  }
  const template = tomlTable(tile['coreTemplate'])
  if (template !== undefined) {
    const count = tomlNumber(template['count'])
    if (count === undefined) {
      report(`tile ${tileRel}: [coreTemplate] has no count (the upstream derivation requires it inline)`)
    } else {
      const include = tomlString(template['include'])
      if (include === undefined) {
        report(`tile ${tileRel}: [coreTemplate] has no include`)
      } else {
        const reference = await resolveCoreInclude(repo, tileDir, include, tileRel, report)
        if (reference !== undefined) {
          cores.push({ ...reference, count })
          coreCount += count
        }
      }
    }
  }
  if (rows.length === 0 && template === undefined) {
    report(
      `tile ${tileRel}: defines no [[cores]]/coreTemplate (the upstream pipeline requires at least one core per tile)`,
    )
  }
  return { path: tileRel, coreCount, cores }
}

/**
 * Walk the `[designs]` include chain of one chip from its directory under
 * `examples/chips/`. See the module doc for the reported defects; the walk
 * continues past defects where it can, so a caller collecting problems sees
 * every one of them in a single pass.
 */
export async function walkDesignChain(
  repo: string,
  chipDir: string,
  include: string,
  report: ProblemReport,
): Promise<ChainWalk> {
  const walk: ChainWalk = { tiles: [], expandedTileCount: 0, expansionComplete: true }
  let designPath: string
  try {
    designPath = resolveInsideRepo(repo, join(chipDir, 'configs'), include, '[designs] include')
  } catch (error) {
    report(`[designs] include "${include}" escapes the repository: ${messageOf(error)}`)
    return walk
  }
  const designRel = relative(repo, designPath)
  const text = await readTextFile(designPath)
  if (text === undefined) {
    report(`design TOML ${designRel} (declared as "${include}" in configs/chip.toml) does not exist`)
    return walk
  }
  let design: TomlTable
  try {
    design = parseToml(text)
  } catch (error) {
    report(`design TOML ${designRel} parse error (${messageOf(error)})`)
    return walk
  }
  walk.path = designRel
  walk.nTiles = tomlNumber(tomlTable(design['top'])?.['nTiles'])
  const designDir = resolve(designPath, '..')
  // Mirror iter_topology_tiles: [[tiles]] entries count one each; a
  // [tileTemplate] count = N materializes N copies of one tile.
  const tiles = tomlArray(design['tiles']) ?? []
  const template = tomlTable(design['tileTemplate'])
  if (tiles.length > 0) {
    for (let i = 0; i < tiles.length; i++) {
      const row = tomlTable(tiles[i])
      if (row === undefined) {
        report(`design ${designRel}: [[tiles]][${i}] is not a table`)
        walk.expansionComplete = false
        continue
      }
      const tileInclude = tomlString(row['include'])
      if (tileInclude === undefined) {
        report(`design ${designRel}: [[tiles]][${i}] has no include`)
        walk.expansionComplete = false
        continue
      }
      const tile = await walkTile(repo, designDir, tileInclude, report)
      if (tile === undefined) {
        walk.expansionComplete = false
        continue
      }
      const tileId = tomlNumber(row['tile_id'])
      walk.tiles.push({ ...tile, ...(tileId !== undefined ? { tileId } : {}) })
      walk.expandedTileCount += 1
    }
  } else if (template !== undefined) {
    const tileInclude = tomlString(template['include'])
    const count = tomlNumber(template['count'])
    if (tileInclude === undefined) {
      report(`design ${designRel}: [tileTemplate] has no include`)
      walk.expansionComplete = false
    }
    if (count === undefined) {
      report(`design ${designRel}: [tileTemplate] has no count (the upstream derivation requires it inline)`)
      walk.expansionComplete = false
    }
    if (tileInclude !== undefined && count !== undefined) {
      const tile = await walkTile(repo, designDir, tileInclude, report)
      if (tile === undefined) {
        walk.expansionComplete = false
      } else {
        walk.tiles.push({ ...tile, instances: count })
        walk.expandedTileCount += count
      }
    }
  } else {
    report(`design ${designRel}: defines neither [[tiles]] nor [tileTemplate] (the upstream pipeline rejects this)`)
    walk.expansionComplete = false
  }
  return walk
}
